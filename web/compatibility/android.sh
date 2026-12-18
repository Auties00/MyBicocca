#!/usr/bin/env bash
set -euo pipefail
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"
# Newer command-line tools may default to ~/.config/.android, while the
# emulator still searches ~/.android. Never rely on either default.
export ANDROID_AVD_HOME="$RUNNER_TEMP/avd"
mkdir -p "$ANDROID_AVD_HOME"
image="system-images;android-$API;google_apis_playstore;x86_64"
sdkmanager "$image" "emulator" "platform-tools"
case "$FAMILY" in
 phone) sizes=("720x1280 320" "1080x2340 440" "1440x3200 540");;
 tablet) sizes=("1200x1920 320" "1600x2560 320");;
 foldable) sizes=("884x2208 420" "1768x2208 420");;
 *) exit 1;;
esac
avdmanager create avd --name ci --package "$image" --device pixel_5 --force <<< no
emulator -list-avds | grep -Fx ci
emulator -avd ci -no-window -no-audio -no-snapshot -no-boot-anim -gpu swiftshader -camera-back none >emulator.log 2>&1 &
pid=$!
for attempt in {1..150}; do
 if ! kill -0 "$pid"; then cat emulator.log; exit 1; fi
 if adb shell getprop sys.boot_completed 2>/dev/null | grep -q 1; then break; fi
 sleep 3
done
adb shell getprop sys.boot_completed | grep -q 1 || { cat emulator.log; exit 1; }
adb shell input keyevent 82
adb shell settings put secure show_ime_with_hard_keyboard 1
adb shell pm path com.android.chrome | grep package:
version=162.0.1
curl -fsSL --retry 3 "https://archive.mozilla.org/pub/fenix/releases/$version/android/fenix-$version-android-x86_64/fenix-$version.multi.android-x86_64.apk" -o "$RUNNER_TEMP/firefox.apk"
echo "2a7e00a2707a011310eb1ceca8b8557b72d423ddeace27fc0f98b3086081d33a  $RUNNER_TEMP/firefox.apk" | sha256sum -c -
adb install -r "$RUNNER_TEMP/firefox.apk"
curl -fsSL --retry 3 https://github.com/mozilla/geckodriver/releases/download/v0.37.1/geckodriver-v0.37.1-linux64.tar.gz -o "$RUNNER_TEMP/gecko.tar.gz"
echo "e815130ea95983e162ae91843b48d3a3ce991735635fce83a647afde21e09f7e  $RUNNER_TEMP/gecko.tar.gz" | sha256sum -c -
tar -xzf "$RUNNER_TEMP/gecko.tar.gz" -C "$RUNNER_TEMP"
"$RUNNER_TEMP/geckodriver" --port 4445 >gecko.log 2>&1 &
status=0
i=0
for config in "${sizes[@]}"; do
 read -r size density <<< "$config"
 adb shell wm size "$size"
 adb shell wm density "$density"
 if (( i % 2 == 0 )); then mode=gestural; theme=no; else mode=threebutton; theme=yes; fi
 adb shell cmd overlay enable-exclusive --category "com.android.internal.systemui.navbar.$mode"
 adb shell cmd uimode night "$theme"
 for browser in chrome firefox; do
  echo "::group::$browser $size $density $mode"
  adb shell settings put system font_scale "$(case $i:$browser in 0:chrome) echo 1;; 0:firefox) echo 1.15;; 1:chrome) echo 1.3;; 1:firefox) echo 1.5;; 2:chrome) echo 0.85;; *) echo 2;; esac)"
  if ! node webdriver.js "$browser"; then status=1; fi
  mv results "device-$browser-$size"
  echo "::endgroup::"
 done
 i=$((i+1))
done
exit "$status"
