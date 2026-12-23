#!/usr/bin/env python3
"""Retake the app's screenshots from the demo build on an emulator.

Builds and installs the demo variant, pins the status bar, then walks the catalogue in
android/app/src/demo/assets/screenshots.json and saves one PNG per shot, per language, per
palette and per light/dark mode.

    python android/tools/screenshots/capture-screenshots.py
    python android/tools/screenshots/capture-screenshots.py --modes dark --only Screenshot_Fees
    python android/tools/screenshots/capture-screenshots.py --changed origin/main
    python android/tools/screenshots/capture-screenshots.py --check-missing
    python android/tools/screenshots/capture-screenshots.py --palettes Default Oceano Bosco
    python android/tools/screenshots/capture-screenshots.py --languages en

Output goes to android/tools/screenshots/<language>/<light|dark>/, next to this script, with other palettes in
<language>/<palette>-<mode>/. Languages default to every one the app declares.

The demo build shares the real app's application id, so it is only ever installed on an
emulator: installing it on a phone would replace the real app and its data.
"""

import argparse
import html
import json
import re
import subprocess
import sys
import time
from xml.etree import ElementTree
from pathlib import Path

ANDROID = Path(__file__).resolve().parents[2]
REPO = ANDROID.parent
CATALOG = ANDROID / "apps/consumer/src/demo/assets/screenshots.json"
APK_DIR = ANDROID / "apps/consumer/build/outputs/apk/demo"
RES = ANDROID / "core/resources/src/main/res"
SCREEN_DIR = "android/feature/"
PACKAGE = "it.attendance100.mybicocca"
RECEIVER = f"{PACKAGE}/.demo.capture.DemoCaptureReceiver"
STATUS_BAR_TIME = "1030"
GRANTED_PERMISSIONS = ("POST_NOTIFICATIONS", "CAMERA")
# Swipes each way that bring any label of a sideways-scrolling row into view.
ROW_SWIPES = 2
# Longer than a tab's floating button keeps its label before folding (FAB_EXPANDED_MS, 3 s, in FabExpansion.kt).
FAB_FOLD_SECONDS = 3.5
# Titles of the windows Android shows for an unresponsive or crashed app.
ERROR_DIALOG = "Application Not Responding|Application Error"
NODE = re.compile(r'text="([^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"')
# Icon-only controls show no text, so they are found by their content description instead.
DESCRIBED_NODE = re.compile(r'content-desc="([^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"')
NODE_BOUNDS = re.compile(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]")
STRING = re.compile(r'<string name="([^"]+)"[^>]*>(.*?)</string>', re.S)
PLURALS = re.compile(r'<plurals name="([^"]+)"[^>]*>(.*?)</plurals>', re.S)
PLURAL_ITEM = re.compile(r'<item quantity="([^"]+)"[^>]*>(.*?)</item>', re.S)

# Subscreen folders whose name differs from the route class they render.
SUBSCREEN_ROUTES = {
    "booking": {"SheetRoute.Appelli"},
    "coursepicker": {"SheetRoute.CourseEditionPicker"},
    "eventdetail": {"SheetRoute.CalendarEvent"},
    "isee": {"SheetRoute.Isee", "SheetRoute.IseeDetail"},
    "language": {"SheetRoute.SettingsLanguage"},
    "refunds": {"SheetRoute.Refunds", "SheetRoute.RefundDetail"},
    "studyplanedit": {"SheetRoute.StudyPlan"},
    "titles": {"SheetRoute.Titles", "SheetRoute.TitleDetail"},
    "yeardetail": {"SheetRoute.EnrollmentDetail"},
}


class Device:
    def __init__(self, serial):
        self.serial = serial

    def adb(self, *args, check=True, binary=False):
        result = subprocess.run(["adb", "-s", self.serial, *args], capture_output=True)
        if check and result.returncode != 0:
            sys.exit(f"adb {' '.join(args)} failed:\n{result.stderr.decode(errors='replace')}")
        return result.stdout if binary else result.stdout.decode(errors="replace").strip()

    def shell(self, command, check=True):
        return self.adb("shell", command, check=check)

    def status_bar(self, command):
        self.shell(f"am broadcast -a com.android.systemui.demo -e command {command}")

    def send(self, key, value):
        self.shell(f"am broadcast -n {RECEIVER} --es {key} {value}")

    def window_xml(self, attempts=5):
        """What is on screen now, or "" if it can't be read.

        uiautomator gives up while the screen keeps animating, and leaves the file of the dump before
        it in place, so that one goes first: otherwise a tap would look for its label on an old screen.
        """
        for _ in range(attempts):
            self.shell("rm -f /sdcard/window.xml")
            self.shell("uiautomator dump /sdcard/window.xml", check=False)
            xml = self.shell("cat /sdcard/window.xml 2>/dev/null", check=False)
            if "<node" in xml:
                return xml
            time.sleep(1)
        return ""

    def tap_label(self, label, attempts=3, gap=1.5, scroll_rows=False):
        """Taps the node showing [label]; retries because a slow emulator can show it late.

        With [scroll_rows], a miss also swipes the rows that scroll sideways before the next try: on
        towards their end first, then back, since the shot before may have left them scrolled.
        """
        if scroll_rows:
            attempts = 2 * ROW_SWIPES + 1
        for attempt in range(attempts):
            if attempt:
                time.sleep(gap)
            xml = self.window_xml()
            # The app may restyle a label (the calendar switcher upper-cases its own), so compare without
            # case, and without the spaces a label with an inline icon starts with ("  Choose pickup").
            matches = [bounds for text, *bounds in NODE.findall(xml) + DESCRIBED_NODE.findall(xml) if same_label(text, label)]
            if matches or (matches := joined_label_bounds(xml, label)):
                left, top, right, bottom = map(int, matches[0])
                self.shell(f"input tap {(left + right) // 2} {(top + bottom) // 2}")
                return True
            if scroll_rows:
                self.scroll_rows(xml, back=attempt >= ROW_SWIPES)
        return False

    def scroll_rows(self, xml, back=False):
        """Swipes every horizontally scrolling row one step on, or [back], to bring a label past the
        screen's edge into view."""
        for left, top, right, bottom in map(lambda b: map(int, b), horizontal_scroll_bounds(xml)):
            y = (top + bottom) // 2
            width = right - left
            start, end = left + width * 4 // 5, left + width // 5
            if back:
                start, end = end, start
            self.shell(f"input swipe {start} {y} {end} {y} 400")

    def blocked(self):
        """Whether a system 'isn't responding' or 'has stopped' dialog is covering the app."""
        return bool(self.shell(f"dumpsys window windows | grep -E '{ERROR_DIALOG}'", check=False))

    def clear_dialog(self):
        """Dismisses a system error dialog if one is up; False if it is still there afterwards.

        A freshly booted CI emulator is slow enough that the launcher can fail to answer in time, and
        the dialog then sits on top of every shot and takes the focus uiautomator reads taps from.
        """
        for _ in range(3):
            if not self.blocked():
                return True
            if not self.tap_label("Wait", attempts=1):
                self.shell("am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS", check=False)
            time.sleep(1)
        return not self.blocked()

    def crashed(self):
        return "CrashActivity" in self.shell("dumpsys activity activities | grep topResumedActivity", check=False)

    def stack(self):
        """The routes on the app's back stack, bottom first; empty until its shell is up."""
        answer = self.shell(f"am broadcast -n {RECEIVER} --ez stack true", check=False)
        match = re.search(r'data="([^"]*)"', answer)
        return [route for route in match.group(1).split(",") if route] if match else []

    def has_language(self, language):
        """Whether the app is pinned to [language]; assumed so where the system can't tell (before Android 13)."""
        answer = self.shell(f"cmd locale get-app-locales {PACKAGE} --user current", check=False)
        match = re.search(r"are \[(.*?)\]", answer)
        return match is None or match.group(1).split(",")[0] == language

    def frame(self):
        return self.adb("exec-out", "screencap", "-p", binary=True)


def same_label(text, label):
    return html.unescape(text).strip().casefold() == label.strip().casefold()


def joined_label_bounds(xml, label):
    """Bounds of a node whose texts, read in order and joined with " · ", make [label]: a control
    that shows its label on two lines, such as an e-learning year segment ("2° anno" over
    "Informatica L"), exposes each line as its own node."""
    try:
        root = ElementTree.fromstring(xml)
    except ElementTree.ParseError:
        return []
    for node in root.iter("node"):
        texts = [child.get("text", "").strip() for child in node.iter("node") if child.get("text", "").strip()]
        if len(texts) > 1 and same_label(" · ".join(texts), label):
            return [NODE_BOUNDS.match(node.get("bounds", "")).groups()]
    return []


def horizontal_scroll_bounds(xml):
    """Bounds of the scrollable nodes shaped like a row (much wider than tall)."""
    try:
        root = ElementTree.fromstring(xml)
    except ElementTree.ParseError:
        return []
    rows = []
    for node in root.iter("node"):
        if node.get("scrollable") != "true":
            continue
        left, top, right, bottom = map(int, NODE_BOUNDS.match(node.get("bounds", "")).groups())
        if right - left > 3 * (bottom - top):
            rows.append((left, top, right, bottom))
    return rows


def pick_emulator(requested):
    lines = subprocess.run(["adb", "devices"], capture_output=True, text=True).stdout.splitlines()[1:]
    online = [line.split()[0] for line in lines if line.strip().endswith("device")]
    emulators = [serial for serial in online if serial.startswith("emulator-")]
    if requested:
        if requested not in emulators:
            sys.exit(f"{requested} is not a running emulator. Running emulators: {emulators or 'none'}")
        return requested
    if len(emulators) != 1:
        sys.exit(f"Expected exactly one running emulator, found {emulators or 'none'}. Pass --serial to choose.")
    return emulators[0]


def build():
    wrapper = str(ANDROID / "gradlew.bat") if sys.platform == "win32" else "./gradlew"
    print("Building the demo APK...")
    if subprocess.run([wrapper, ":apps:consumer:assembleDemo", "-q"], cwd=ANDROID).returncode != 0:
        sys.exit("The demo build failed.")


def install(device):
    abi = device.shell("getprop ro.product.cpu.abi")
    candidates = sorted(APK_DIR.glob(f"*-{abi}-*.apk")) or sorted(APK_DIR.glob("*-universal-*.apk"))
    if not candidates:
        sys.exit(f"No demo APK for {abi} in {APK_DIR}. Run without --skip-build.")
    print(f"Installing {candidates[-1].name}...")
    device.adb("install", "-r", str(candidates[-1]))


def grant_permissions(device):
    """Grants up front what a shot would otherwise ask for: a system permission dialog stays on top
    of every later shot, as the camera one did after the CoffeecApp QR scanner."""
    for permission in GRANTED_PERMISSIONS:
        device.shell(f"pm grant {PACKAGE} android.permission.{permission}", check=False)


def app_languages():
    """The languages the app declares, default first, so a new translation is picked up on its own."""
    return re.findall(r'android:name="([^"]+)"', (RES / "xml/locales_config.xml").read_text(encoding="utf-8"))


def strings_for(language):
    """String resources as the app resolves them for a language: its own values over the default ones."""
    strings = {}
    for folder in (RES / "values", RES / f"values-{language}"):
        for file in sorted(folder.glob("strings*.xml")):
            for name, value in STRING.findall(file.read_text(encoding="utf-8")):
                strings[name] = html.unescape(value).replace("\\'", "'").replace('\\"', '"').strip()
    return strings


def plurals_for(language):
    """Plural resources for a language, as {name: {quantity: text}}, its own values over the default ones."""
    plurals = {}
    for folder in (RES / "values", RES / f"values-{language}"):
        for file in sorted(folder.glob("strings*.xml")):
            for name, body in PLURALS.findall(file.read_text(encoding="utf-8")):
                plurals[name] = {
                    quantity: html.unescape(text).replace("\'", "'").replace('\\"', '"').strip()
                    for quantity, text in PLURAL_ITEM.findall(body)
                }
    return plurals


def plural_label(plurals, key):
    """The text of a "plural:<name>:<count>" tap for this language, or None. Only "one" and "other" are needed so far."""
    _, name, count = key.split(":")
    forms = plurals.get(name)
    if not forms:
        return None
    text = forms.get("one" if int(count) == 1 else "other") or forms.get("other")
    return text.replace("%1$d", count) if text else None


def tap_label_text(key, strings, plurals):
    """The text a tap key stands for in this language, or None if a resource it names is missing.

    "text:..." is text the app shows that is not a string resource, such as a demo dish name.
    "plural:<name>:<count>" is a plural resource as shown for that count.
    "string:<name>:<arg>" is a string resource with its one placeholder filled in.
    "join:<key>|<key>..." is a label shown on several lines, such as an e-learning year segment;
    each part is a tap key of its own.
    """
    if key.startswith("text:"):
        return key[len("text:"):]
    if key.startswith("plural:"):
        return plural_label(plurals, key)
    if key.startswith("string:"):
        _, name, arg = key.split(":", 2)
        text = strings.get(name)
        return re.sub(r"%1\$[ds]", arg, text) if text is not None else None
    if key.startswith("join:"):
        parts = [tap_label_text(part, strings, plurals) for part in key[len("join:"):].split("|")]
        return None if None in parts else " · ".join(parts)
    return strings.get(key)


def shot_folder(out, language, palette, mode):
    return out / language / (mode if palette == "Default" else f"{palette.lower()}-{mode}")


def missing_shots(shots, out, languages, palettes, modes):
    """Shot names missing at least one PNG on disk for the requested languages, palettes and modes."""
    return [
        shot["name"]
        for shot in shots
        if any(
            not (shot_folder(out, language, palette, mode) / f"{shot['name']}.png").is_file()
            for language in languages
            for palette in palettes
            for mode in modes
        )
    ]


def shots_for_screen_path(shots, rel_path):
    """Shot names whose screen lives under a changed path in ui/screen/."""
    parts = rel_path.split("/")
    area = parts[0].casefold()
    if len(parts) >= 3 and parts[1] == "subscreen":
        sub = parts[2].casefold()
        if sub == "buildingslist":
            return [shot["name"] for shot in shots if shot.get("buildingsList")]
        if sub == "buildingdetail":
            return [shot["name"] for shot in shots if shot.get("building")]
        target_routes = {r.casefold() for r in SUBSCREEN_ROUTES.get(sub, set())} | {
            f"approute.{sub}",
            f"sheetroute.{sub}",
        }
        return [
            shot["name"]
            for shot in shots
            if any(route["type"].casefold() in target_routes for route in shot.get("routes", []))
        ]
    if area in {"profile", "settings"}:
        target = f"approute.{area}"
        return [
            shot["name"]
            for shot in shots
            if [r["type"].casefold() for r in shot.get("routes", [])] == [target]
        ]
    return [
        shot["name"]
        for shot in shots
        if shot["tab"].casefold() == area and not shot.get("routes")
    ]


def changed_shots(shots, base_ref, out, languages, palettes, modes):
    """Shots that are missing on disk, altered in screenshots.json, or backed by a changed screen."""
    needed = set(missing_shots(shots, out, languages, palettes, modes))

    catalog_rel = CATALOG.relative_to(REPO).as_posix()
    base_catalog = subprocess.run(
        ["git", "show", f"{base_ref}:{catalog_rel}"],
        cwd=REPO,
        capture_output=True,
        text=True,
    )
    if base_catalog.returncode == 0:
        before = {shot["name"]: shot for shot in json.loads(base_catalog.stdout).get("shots", [])}
        for shot in shots:
            if before.get(shot["name"]) != shot:
                needed.add(shot["name"])

    diff = subprocess.run(
        ["git", "diff", "--name-only", f"{base_ref}...HEAD"],
        cwd=REPO,
        capture_output=True,
        text=True,
    )
    if diff.returncode == 0:
        for line in diff.stdout.splitlines():
            path = line.strip().replace("\\", "/")
            if path.startswith(SCREEN_DIR):
                needed.update(shots_for_screen_path(shots, path[len(SCREEN_DIR):]))

    return [shot["name"] for shot in shots if shot["name"] in needed]


def pin_status_bar(device):
    device.shell("settings put global sysui_demo_allowed 1")
    for command in (
        "enter",
        f"clock -e hhmm {STATUS_BAR_TIME}",
        "notifications -e visible false",
        "battery -e level 100 -e plugged false",
        "network -e wifi show -e level 4 -e fully true",
        "network -e mobile hide",
        "status -e location hide -e bluetooth hide -e volume hide -e alarm hide",
    ):
        device.status_bar(command)


def launch(device, wait):
    """Starts the app fresh and waits until its shell is on screen, however long the splash takes."""
    device.shell(f"am force-stop {PACKAGE}")
    device.shell(f"monkey -p {PACKAGE} -c android.intent.category.LAUNCHER 1")
    deadline = time.time() + wait
    while time.time() < deadline and not device.stack():
        time.sleep(1)
    if not device.stack():
        sys.exit(f"The app did not reach its main screen within {wait:.0f} seconds.")
    time.sleep(2)


def expected_stack(shot):
    return ["AppRoute.TabRoot"] + [route["type"] for route in shot.get("routes", [])]


def steady_frame(device, attempts=8, gap=0.7):
    """A frame that matches the one before it: transitions and loading have finished."""
    previous = device.frame()
    for _ in range(attempts):
        time.sleep(gap)
        current = device.frame()
        if current == previous:
            return current
        previous = current
    return previous


def capture(device, shot, folder, where, strings, plurals, args, problems):
    for attempt in range(2):
        device.send("shot", shot["name"])
        time.sleep(args.settle)
        if device.stack() == expected_stack(shot):
            break
    else:
        problems.append(f"{where}: landed on {device.stack()}, expected {expected_stack(shot)}; shot skipped")
        print(f"  {shot['name']} (wrong screen)")
        return
    if not device.clear_dialog():
        problems.append(f"{where}: a system dialog covers the screen; shot skipped")
        print(f"  {shot['name']} (system dialog)")
        return
    for key in shot.get("tap", []):
        label = tap_label_text(key, strings, plurals)
        if label is None:
            problems.append(f"{where}: no string resource named {key}")
        elif not device.tap_label(label, scroll_rows=shot["tab"] == "Elearning" and not shot.get("routes")):
            problems.append(f'{where}: no "{label}" on screen to tap')
        time.sleep(args.settle)
    if device.crashed():
        problems.append(f"{where}: the app crashed, shot skipped")
        print(f"  {shot['name']} (crashed)")
        launch(device, args.launch_wait)
        return
    # A tab's button may still be open, and the screen looks settled until it folds.
    frame = steady_frame(device) if shot.get("routes") else steady_frame(device, gap=FAB_FOLD_SECONDS)
    # Checked after the frame is taken, so a dialog that appeared meanwhile can't slip into the file.
    if device.blocked():
        problems.append(f"{where}: a system dialog covered the screen; shot skipped")
        print(f"  {shot['name']} (system dialog)")
        return
    path = folder / f"{shot['name']}.png"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(frame)
    print(f"  {shot['name']}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--serial", help="emulator to use when more than one is running")
    parser.add_argument("--out", type=Path, default=Path(__file__).resolve().parent, help="output folder")
    parser.add_argument("--languages", nargs="+", default=app_languages(), help="app languages to capture (default: all)")
    parser.add_argument("--modes", nargs="+", choices=["light", "dark"], default=["light", "dark"])
    parser.add_argument("--palettes", nargs="+", default=["Default"], help="app colour palettes to capture")
    parser.add_argument("--only", nargs="+", help="capture just these shot names")
    parser.add_argument("--changed", metavar="BASE", help="capture only shots missing on disk or changed since BASE")
    parser.add_argument("--list-changed", metavar="BASE", help="list shots missing on disk or changed since BASE and exit")
    parser.add_argument("--check-missing", action="store_true", help="list shots missing any PNG on disk and exit 1 if non-empty")
    parser.add_argument("--skip-build", action="store_true", help="install the APK already built")
    parser.add_argument("--skip-install", action="store_true", help="use the build already on the emulator")
    parser.add_argument("--launch-wait", type=float, default=60, help="longest to wait for the app to start, in seconds")
    parser.add_argument("--settle", type=float, default=2, help="seconds to wait after each navigation or tap")
    args = parser.parse_args()

    shots = json.loads(CATALOG.read_text(encoding="utf-8"))["shots"]
    if args.only:
        unknown = set(args.only) - {shot["name"] for shot in shots}
        if unknown:
            sys.exit(f"Not in the catalogue: {sorted(unknown)}")
        shots = [shot for shot in shots if shot["name"] in args.only]

    if args.check_missing:
        missing = missing_shots(shots, args.out, args.languages, args.palettes, args.modes)
        for name in missing:
            print(name)
        sys.exit(1 if missing else 0)

    if args.list_changed:
        for name in changed_shots(shots, args.list_changed, args.out, args.languages, args.palettes, args.modes):
            print(name)
        return

    if args.changed:
        names = changed_shots(shots, args.changed, args.out, args.languages, args.palettes, args.modes)
        if not names:
            print("No new, changed or missing screenshots.")
            return
        print(f"Capturing {len(names)} changed/missing shot(s): {', '.join(names)}")
        shots = [shot for shot in shots if shot["name"] in set(names)]

    device = Device(pick_emulator(args.serial))
    if not args.skip_install:
        if not args.skip_build:
            build()
        install(device)
    grant_permissions(device)

    was_night = "yes" in device.shell("cmd uimode night")
    # Keeps "isn't responding" and crash dialogs from being shown at all; the old value is put back after.
    hidden_dialogs = device.shell("settings get global hide_error_dialogs")
    device.shell("settings put global hide_error_dialogs 1")
    pin_status_bar(device)
    problems = []
    try:
        # Android drops broadcasts to an app that was never opened, so the first language would be lost.
        launch(device, args.launch_wait)
        for language in args.languages:
            strings = strings_for(language)
            plurals = plurals_for(language)
            for palette in args.palettes:
                for mode in args.modes:
                    folder = shot_folder(args.out, language, palette, mode)
                    print(f"\n{language} / {palette} / {mode} -> {folder}")
                    device.shell(f"cmd uimode night {'yes' if mode == 'dark' else 'no'}")
                    device.send("language", language)
                    device.send("palette", palette)
                    time.sleep(1)
                    if not device.has_language(language):
                        sys.exit(f"The app did not switch to {language}.")
                    launch(device, args.launch_wait)
                    for shot in shots:
                        where = f"{language}/{folder.name}/{shot['name']}"
                        capture(device, shot, folder, where, strings, plurals, args, problems)
    finally:
        device.status_bar("exit")
        device.shell(f"cmd uimode night {'yes' if was_night else 'no'}")
        if hidden_dialogs in ("", "null"):
            device.shell("settings delete global hide_error_dialogs")
        else:
            device.shell(f"settings put global hide_error_dialogs {hidden_dialogs}")

    if problems:
        print("\nFinished with problems:")
        for problem in problems:
            print(f"  {problem}")
        sys.exit(1)
    print("\nDone.")


if __name__ == "__main__":
    main()
