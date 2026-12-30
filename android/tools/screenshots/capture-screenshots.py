#!/usr/bin/env python3
"""Retake the app's screenshots from the demo build on an emulator.

Builds and installs the demo variant, pins the status bar, then walks the catalogue in
android/apps/consumer/src/demo/assets/screenshots.json and saves one PNG per shot, per language,
per palette and per light/dark mode.

    python android/tools/screenshots/capture-screenshots.py
    python android/tools/screenshots/capture-screenshots.py --modes dark --only Screenshot_Fees
    python android/tools/screenshots/capture-screenshots.py --changed origin/main
    python android/tools/screenshots/capture-screenshots.py --palettes Default Oceano Bosco
    python android/tools/screenshots/capture-screenshots.py --languages en
    python android/tools/screenshots/capture-screenshots.py --skip-build --part 2/6 --out /tmp/pictures

These print and take nothing: the shots to retake as one line of JSON, with the parts to split them
into for --part; the names alone; the names of shots missing a picture (exit 1 if any).

    python android/tools/screenshots/capture-screenshots.py --plan --changed origin/main
    python android/tools/screenshots/capture-screenshots.py --list-changed origin/main
    python android/tools/screenshots/capture-screenshots.py --check-missing

Output goes to android/tools/screenshots/<language>/<light|dark>/, next to this script, with other palettes in
<language>/<palette>-<mode>/. Languages default to every one the app declares.

The demo build shares the real app's application id, so it is only ever installed on an
emulator: installing it on a phone would replace the real app and its data. The emulator's image
must allow root ("Google APIs", not "Google Play"), to keep the app from the network.
"""

import argparse
import html
import json
import math
import re
import subprocess
import sys
import time
from xml.etree import ElementTree
from itertools import groupby
from pathlib import Path
from typing import NamedTuple

from changed import ANDROID, CATALOG, REPO, altered_since

HERE = Path(__file__).resolve().parent
APK_DIR = ANDROID / "apps/consumer/build/outputs/apk/demo"
RES = ANDROID / "core/resources/src/main/res"
PACKAGE = "it.attendance100.mybicocca"
RECEIVER = f"{PACKAGE}/.demo.capture.DemoCaptureReceiver"
STATUS_BAR_TIME = "1030"
# What one emulator takes in under three minutes on GitHub's machines, after as long to start.
PICTURES_PER_PART = 62
SYSTEM_UI_WAIT = 60
GRANTED_PERMISSIONS = ("POST_NOTIFICATIONS", "CAMERA")
# Swipes each way that bring any label of a sideways-scrolling row into view.
ROW_SWIPES = 2
# Longer than a tab's floating button keeps its label before folding (FAB_EXPANDED_MS, 3 s, in FabExpansion.kt).
FAB_FOLD_SECONDS = 3.5
# With no time to run, every animation is at its end at once and an endless one stands still, as do the
# theme previews and the student card: a screen that moves by itself is never the same twice.
ANIMATIONS = ("window_animation_scale", "transition_animation_scale", "animator_duration_scale")
# Titles of the windows Android shows for an unresponsive or crashed app.
ERROR_DIALOG = "Application Not Responding|Application Error"
NODE = re.compile(r'text="([^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"')
# Icon-only controls show no text, so they are found by their content description instead.
DESCRIBED_NODE = re.compile(r'content-desc="([^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"')
NODE_BOUNDS = re.compile(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]")
STRING = re.compile(r'<string name="([^"]+)"[^>]*>(.*?)</string>', re.S)
PLURALS = re.compile(r'<plurals name="([^"]+)"[^>]*>(.*?)</plurals>', re.S)
PLURAL_ITEM = re.compile(r'<item quantity="([^"]+)"[^>]*>(.*?)</item>', re.S)


class Picture(NamedTuple):
    shot: dict
    language: str
    palette: str
    mode: str

    @property
    def file(self):
        """Its place under the pictures' folder."""
        folder = self.mode if self.palette == "Default" else f"{self.palette.lower()}-{self.mode}"
        return Path(self.language, folder, f"{self.shot['name']}.png")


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

    def put_setting(self, name, value):
        """Changes a global setting; what it was, to put back later."""
        before = self.shell(f"settings get global {name}")
        if value in ("", "null"):
            self.shell(f"settings delete global {name}")
        else:
            self.shell(f"settings put global {name} {value}")
        return before

    def become_root(self):
        self.adb("root")
        self.adb("wait-for-device")

    def restart_system_ui(self):
        """Starts the status bar anew: the one from the emulator's start sometimes keeps its clock 14 dp
        too far left, for as long as it runs."""
        before = self.shell("pidof com.android.systemui", check=False)
        self.shell("pkill -f com.android.systemui")
        deadline = time.time() + SYSTEM_UI_WAIT
        while time.time() < deadline:
            time.sleep(1)
            now = self.shell("pidof com.android.systemui", check=False)
            if now and now != before and "StatusBar" in self.shell("dumpsys window windows | grep 'Window #'", check=False):
                time.sleep(3)
                return
        sys.exit(f"The status bar did not come back within {SYSTEM_UI_WAIT} seconds.")

    def cut_off(self, off=True):
        """Keeps the app, and only it, from the network, or with [off] false lets it back: the demo's data
        names pictures on other hosts. The device stays online, so nothing on screen says otherwise."""
        uid = re.search(rf"package:{PACKAGE} uid:(\d+)", self.shell(f"pm list packages -U {PACKAGE}")).group(1)
        for tables in ("iptables", "ip6tables"):
            self.shell(f"{tables} -{'I' if off else 'D'} OUTPUT ! -o lo -m owner --uid-owner {uid} -j REJECT")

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


def pictures_of(shots, args):
    return [
        Picture(shot, language, palette, mode)
        for language in args.languages
        for palette in args.palettes
        for mode in args.modes
        for shot in shots
    ]


def missing_shots(shots, args):
    """Shots without one of their pictures."""
    missing = {picture.shot["name"] for picture in pictures_of(shots, args) if not (HERE / picture.file).is_file()}
    return [shot for shot in shots if shot["name"] in missing]


def changed_shots(shots, base, args):
    """Shots that a change since [base] can alter, and those without a picture."""
    needed = [*altered_since(base, shots), *missing_shots(shots, args)]
    return [shot for shot in shots if shot in needed]


def part_of(pictures, part):
    """The pictures of one part, "2/3": every picture is in exactly one, and no part has two more than another."""
    match = re.fullmatch(r"([1-9]\d*)/([1-9]\d*)", part)
    index, parts = map(int, match.groups()) if match else (1, 0)
    if index > parts:
        sys.exit(f"Not a part: {part}")
    return pictures[(index - 1) * len(pictures) // parts : index * len(pictures) // parts]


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


def steady_frame(device, attempts=12, gap=0.5):
    """A frame that matches the one before it: transitions and loading have finished. None if none does."""
    previous = device.frame()
    for _ in range(attempts):
        time.sleep(gap)
        current = device.frame()
        if current == previous:
            return current
        previous = current
    return None


def capture(device, picture, strings, plurals, args, problems):
    shot = picture.shot
    where = picture.file.with_suffix("").as_posix()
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
            problems.append(f"{where}: no string resource named {key}; shot skipped")
            return
        if not device.tap_label(label, scroll_rows=shot["tab"] == "Elearning" and not shot.get("routes")):
            problems.append(f'{where}: no "{label}" on screen to tap; shot skipped')
            print(f"  {shot['name']} (nothing to tap)")
            return
        time.sleep(args.settle)
    if device.crashed():
        problems.append(f"{where}: the app crashed, shot skipped")
        print(f"  {shot['name']} (crashed)")
        launch(device, args.launch_wait)
        return
    # A tab's button may still be open, and the screen looks settled until it folds.
    frame = steady_frame(device) if shot.get("routes") else steady_frame(device, gap=FAB_FOLD_SECONDS)
    if frame is None:
        problems.append(f"{where}: the screen never stands still; shot skipped")
        print(f"  {shot['name']} (never still)")
        return
    # Checked after the frame is taken, so a dialog that appeared meanwhile can't slip into the file.
    if device.blocked():
        problems.append(f"{where}: a system dialog covered the screen; shot skipped")
        print(f"  {shot['name']} (system dialog)")
        return
    path = args.out / picture.file
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(frame)
    print(f"  {shot['name']}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--serial", help="emulator to use when more than one is running")
    parser.add_argument("--out", type=Path, default=HERE, help="output folder")
    parser.add_argument("--languages", nargs="+", default=app_languages(), help="app languages to capture (default: all)")
    parser.add_argument("--modes", nargs="+", choices=["light", "dark"], default=["light", "dark"])
    parser.add_argument("--palettes", nargs="+", default=["Default"], help="app colour palettes to capture")
    parser.add_argument("--only", nargs="+", help="capture just these shot names")
    parser.add_argument("--changed", metavar="BASE", help="capture only shots without a picture or changed since BASE")
    parser.add_argument("--list-changed", metavar="BASE", help="list shots without a picture or changed since BASE and exit")
    parser.add_argument("--check-missing", action="store_true", help="list shots without one of their pictures and exit 1 if there are any")
    parser.add_argument("--plan", action="store_true", help="print the shots and the parts to split them into as JSON and exit")
    parser.add_argument("--part", default="1/1", help='capture one part of the pictures, such as "2/6"')
    parser.add_argument("--skip-build", action="store_true", help="install the APK already built")
    parser.add_argument("--skip-install", action="store_true", help="use the build already on the emulator")
    parser.add_argument("--launch-wait", type=float, default=60, help="longest to wait for the app to start, in seconds")
    parser.add_argument("--settle", type=float, default=1, help="seconds to wait after each navigation or tap")
    args = parser.parse_args()

    shots = json.loads((REPO / CATALOG).read_text(encoding="utf-8"))["shots"]
    if args.only:
        unknown = set(args.only) - {shot["name"] for shot in shots}
        if unknown:
            sys.exit(f"Not in the catalogue: {sorted(unknown)}")
        shots = [shot for shot in shots if shot["name"] in args.only]

    if args.check_missing:
        missing = missing_shots(shots, args)
        for shot in missing:
            print(shot["name"])
        sys.exit(1 if missing else 0)

    if base := args.changed or args.list_changed:
        shots = changed_shots(shots, base, args)
    if args.list_changed:
        for shot in shots:
            print(shot["name"])
        return

    pictures = pictures_of(shots, args)
    if args.plan:
        parts = math.ceil(len(pictures) / PICTURES_PER_PART)
        plan = {"shots": [shot["name"] for shot in shots], "pictures": len(pictures), "parts": [f"{n}/{parts}" for n in range(1, parts + 1)]}
        print(json.dumps(plan, separators=(",", ":")))
        return

    pictures = part_of(pictures, args.part)
    if not pictures:
        print("No new, changed or missing screenshots.")
        return
    print(f"Taking {len(pictures)} pictures of {len(shots)} shots")

    device = Device(pick_emulator(args.serial))
    if not args.skip_install:
        if not args.skip_build:
            build()
        install(device)
    grant_permissions(device)
    device.become_root()
    device.restart_system_ui()

    was_night = "yes" in device.shell("cmd uimode night")
    # Keeps "isn't responding" and crash dialogs from being shown at all.
    settings = {"hide_error_dialogs": "1", **dict.fromkeys(ANIMATIONS, "0")}
    settings = {name: device.put_setting(name, value) for name, value in settings.items()}
    device.cut_off()
    pin_status_bar(device)
    problems = []
    try:
        # Android drops broadcasts to an app that was never opened, so the first language would be lost.
        launch(device, args.launch_wait)
        for (language, palette, mode), group in groupby(pictures, key=lambda picture: picture[1:]):
            print(f"\n{language} / {palette} / {mode}")
            strings, plurals = strings_for(language), plurals_for(language)
            device.shell(f"cmd uimode night {'yes' if mode == 'dark' else 'no'}")
            device.send("language", language)
            device.send("palette", palette)
            time.sleep(1)
            if not device.has_language(language):
                sys.exit(f"The app did not switch to {language}.")
            launch(device, args.launch_wait)
            for picture in group:
                capture(device, picture, strings, plurals, args, problems)
                if picture.shot.get("restart"):
                    launch(device, args.launch_wait)
    finally:
        device.cut_off(off=False)
        device.status_bar("exit")
        device.shell(f"cmd uimode night {'yes' if was_night else 'no'}")
        for name, value in settings.items():
            device.put_setting(name, value)

    if problems:
        print("\nFinished with problems:")
        for problem in problems:
            print(f"  {problem}")
        sys.exit(1)
    print("\nDone.")


if __name__ == "__main__":
    main()
