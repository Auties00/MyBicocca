"""Which shots a change can alter: those whose screens use a changed file, directly or through others.

Read from the code itself. Each route's screen is what its `entry<Route> { … }` block names, a tab's
what its branch in the shell names, and a file uses another when it imports one of its declarations,
or names one of its own package. So a screen that moves to another module needs no list kept here.
"""

import json
import re
import subprocess
from functools import cache
from pathlib import Path

ANDROID = Path(__file__).resolve().parents[2]
REPO = ANDROID.parent
CATALOG = "android/apps/consumer/src/demo/assets/screenshots.json"
SHELL = "android/apps/consumer/src/main/java/it/attendance100/mybicocca/ui/navigation/MainShell.kt"
RES = "android/core/resources/src/main/res/"

# What every screen is built from without naming it: a change here can alter any shot.
EVERY_SHOT = (
    "android/data-demo/src/main/",
    "android/apps/consumer/src/demo/java/",
    "android/apps/consumer/src/demo/res/",
    "android/gradle/libs.versions.toml",
    "android/tools/screenshots/capture-screenshots.py",
    f"{RES}font",
)
# Data the map reads by path.
MAP_DATA = ("android/feature/map/src/main/assets/", "android/data/src/main/assets/buildings.json")
# The shell makes every screen's view model and hands it on, and opens the search over any of them:
# a screen counts where a shot opens it, not where the shell names it.
APP = "android/apps/consumer/src/main/"
FEATURES = "android/feature/"

SOURCES = re.compile(r"^android/(?!.*/src/(?:test|androidTest|testDemo|live|demoRelease)/).*\.kt$")
COMMENT = re.compile(r"/\*.*?\*/|//[^\n]*", re.S)
PACKAGE = re.compile(r"^package\s+([\w.]+)", re.M)
IMPORT = re.compile(r"^import\s+([\w.]+)(?:\s+as\s+(\w+))?", re.M)
DECLARATION = re.compile(
    r"^(?:@[\w.]+(?:\([^\n]*?\))?\s+)*(?:(?:public|internal|private|open|abstract|sealed|data|enum|annotation|value|inline"
    r"|suspend|const|lateinit|operator|infix|tailrec|override)\s+)*"
    r"(?:fun\s+interface|class|interface|object|fun|val|var|typealias)\s+(?:<[^>]*>\s+)?(?:[^\n(={:]*\.)?(\w+)",
    re.M,
)
WORD = re.compile(r"\b[A-Za-z_]\w*\b")
RESOURCE = re.compile(r"\bR\.(string|plurals|drawable)\.(\w+)")
VALUE = re.compile(r'<(string|plurals)\s+name="(\w+)"([^>]*>.*?)</\1>', re.S)
ENTRY = re.compile(r"\bentry<((?:App|Sheet)Route\.\w+)>")
TAB = re.compile(r"\bShellTab\.(\w+)\s*->\s*(?=\w+\()")
CLOSING = {"(": ")", "{": "}"}


def git(*args):
    result = subprocess.run(["git", *args], cwd=REPO, capture_output=True, text=True, encoding="utf-8")
    if result.returncode != 0:
        raise SystemExit(f"git {' '.join(args)}: {result.stderr.strip()}")
    return result.stdout


def text_at(commit, path):
    """A file as it was, or None when it wasn't there."""
    there = git("ls-tree", "--name-only", "--full-tree", commit, "--", path)
    return git("show", f"{commit}:{path}") if there else None


@cache
def text_of(path):
    return COMMENT.sub("", (REPO / path).read_text(encoding="utf-8"))


@cache
def declarations():
    """Every top-level declaration of the app's code, as {package: {name: {files}}}."""
    found = {}
    for path in git("ls-files", "android").splitlines():
        if not SOURCES.match(path) or not (REPO / path).is_file():
            continue
        text = text_of(path)
        package = PACKAGE.search(text)
        names = found.setdefault(package.group(1) if package else "", {})
        for name in DECLARATION.findall(text):
            names.setdefault(name, set()).add(path)
    return found


@cache
def imports_of(path):
    """What each name stands for in this file: {name: files that declare it}."""
    known = declarations()
    text = text_of(path)
    package = PACKAGE.search(text)
    names = dict(known.get(package.group(1) if package else "", {}))
    for full, alias in IMPORT.findall(text):
        parts = full.split(".")
        # `import a.b.Outer.Inner` is declared by Outer.
        for end in range(len(parts), 1, -1):
            files = known.get(".".join(parts[: end - 1]), {}).get(parts[end - 1])
            if files:
                names[alias or parts[-1]] = files
                break
    return names


def used_by(path, text):
    """The files whose declarations this piece of the file names."""
    names = imports_of(path)
    body = IMPORT.sub("", text)
    found = {file for word in set(WORD.findall(body)) for file in names.get(word, ())}
    return found - {path}


@cache
def uses(path):
    found = used_by(path, text_of(path))
    return frozenset(file for file in found if not (path.startswith(APP) and file.startswith(FEATURES)))


def reach(starts):
    seen, pending = set(starts), list(starts)
    while pending:
        for path in uses(pending.pop()):
            if path not in seen:
                seen.add(path)
                pending.append(path)
    return frozenset(seen)


def block_end(text, start):
    """Where the call that starts here ends: past its (…) and the {…} that follows."""
    at = start
    for opening in "({":
        while at < len(text) and text[at].isspace():
            at += 1
        if at < len(text) and text[at] == opening:
            depth = 0
            while at < len(text):
                depth += (text[at] == opening) - (text[at] == CLOSING[opening])
                at += 1
                if depth == 0:
                    break
    return at


@cache
def screens():
    """What each route and each tab shows, as {route or tab: (file, text)}; a file's own rest under its path."""
    found = {}
    paths = [path for path in git("grep", "-lE", r"entry<(App|Sheet)Route\.", "--", "android/*.kt").splitlines() if SOURCES.match(path)]
    for path in paths:
        text = text_of(path)
        rest, last = [], 0
        for match in ENTRY.finditer(text):
            if match.start() < last:
                continue
            end = block_end(text, match.end())
            block = text[match.start() : end]
            if match.group(1) == "AppRoute.TabRoot":
                block = without_tabs(path, block, found)
            found[match.group(1)] = (path, block)
            rest.append(text[last : match.start()])
            last = end
        rest.append(text[last:])
        found[path] = (path, "".join(rest))
    return found


def without_tabs(path, block, found):
    rest, last = [], 0
    for match in TAB.finditer(block):
        call = re.compile(r"\w+").match(block, match.end()).end()
        end = block_end(block, call)
        found[match.group(1)] = (path, block[match.start() : end])
        rest.append(block[last : match.start()])
        last = end
    return "".join(rest) + block[last:]


@cache
def files_of_screen(name):
    if name not in screens():
        raise SystemExit(f"No entry<{name}> block or tab branch found for a shot of {CATALOG}")
    path, text = screens()[name]
    starts = used_by(path, text)
    if name == SHELL:
        starts = {file for file in starts if not file.startswith(FEATURES)}
    elif path != SHELL and not set(DECLARATION.findall(text_of(path))).isdisjoint(WORD.findall(text)):
        starts |= used_by(path, screens()[path][1])
    return reach(starts) | {path}


def files_of_shot(shot):
    """What a shot is made of: the shell, its tab, seen behind a sheet too, and the screens opened over it."""
    names = [SHELL, "AppRoute.TabRoot", shot["tab"], *(route["type"] for route in shot.get("routes", []))]
    return frozenset().union(*(files_of_screen(name) for name in names))


def values_of(text):
    """The strings and plurals of a values file, as {(kind, name): text}."""
    return {(kind, name): value for kind, name, value in VALUE.findall(text or "")}


def altered_since(base, shots):
    """The shots that a change since [base] can alter, or that screenshots.json takes differently now."""
    since = git("merge-base", base, "HEAD").strip()
    changed = [path for path in git("diff", "--name-only", "--no-renames", since, "HEAD").splitlines() if path.startswith("android/")]
    if any(path.startswith(EVERY_SHOT) for path in changed):
        return list(shots)

    files, resources, tabs = set(), set(), set()
    for path in changed:
        if path.startswith(f"{RES}drawable"):
            resources.add(("drawable", Path(path).name.split(".")[0]))
        elif path.startswith(RES) and Path(path).name.startswith("strings"):
            now = (REPO / path).read_text(encoding="utf-8") if (REPO / path).is_file() else None
            before, after = values_of(text_at(since, path)), values_of(now)
            resources |= {key for key in before.keys() | after.keys() if before.get(key) != after.get(key)}
        elif path.startswith(RES):
            return list(shots)
        elif SOURCES.match(path):
            files.add(path)
        if path.startswith(MAP_DATA):
            tabs.add("Map")
    before = text_at(since, CATALOG)
    taken = {json.dumps(shot, sort_keys=True) for shot in json.loads(before)["shots"]} if before else set()

    def altered(shot):
        if json.dumps(shot, sort_keys=True) not in taken or shot["tab"] in tabs:
            return True
        made = files_of_shot(shot)
        return not files.isdisjoint(made) or any(not resources.isdisjoint(RESOURCE.findall(text_of(path))) for path in made)

    return [shot for shot in shots if altered(shot)]
