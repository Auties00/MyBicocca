#!/usr/bin/env bash
set -euo pipefail
# A frozen emulator never answers. Without a limit one command holds the job until GitHub ends it,
# hours later, with nothing to show.
adb() {
 local limit=90
 case "${1:-}" in install|wait-for-device|pull) limit=400;; esac
 timeout --kill-after=10s "$limit" adb "$@"
}
export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
# Newer command-line tools may default to ~/.config/.android, while the
# emulator still searches ~/.android. Never rely on either default.
export ANDROID_AVD_HOME="$RUNNER_TEMP/avd"
mkdir -p "$ANDROID_AVD_HOME"
# setup-android installs current tools on PATH. The runner's "latest" alias
# can still point to 12.0, which writes target=android-0 for API 37.
command -v avdmanager
sdkmanager --version
case "$BROWSER" in
 chrome) target=google_apis_playstore;;
 firefox|samsung) target=google_apis;;
 *) exit 1;;
esac
image="system-images;android-$API;$target;x86_64"
sdkmanager "$image" "emulator" "platform-tools"
case "$FAMILY" in
 phone) sizes=("720x1280 320" "1080x2340 440" "1440x3200 540");;
 tablet) sizes=("1200x1920 320" "1600x2560 320");;
 foldable) sizes=("884x2208 420" "1768x2208 420");;
 *) exit 1;;
esac
avdmanager create avd --name ci --package "$image" --device pixel_5 --force <<< no
emulator -list-avds | grep -Fx ci
grep '^target=' "$ANDROID_AVD_HOME/ci.ini"
if grep -qx 'target=android-0' "$ANDROID_AVD_HOME/ci.ini"; then exit 1; fi
# Recent system images can leave too little writable space to stage an APK.
config="$ANDROID_AVD_HOME/ci.avd/config.ini"
sed -i '/^disk.dataPartition.size[[:space:]]*=/d' "$config"
echo "disk.dataPartition.size=8192M" >> "$config"
df -h "$ANDROID_AVD_HOME"
# Generate the host key before the Play Store image imports it during first boot.
adb start-server
emulator -avd ci -cores 4 -memory 4096 -no-window -no-audio -no-snapshot -no-boot-anim -gpu swiftshader -camera-back none >emulator.log 2>&1 &
pid=$!
for attempt in {1..150}; do
 if ! kill -0 "$pid"; then cat emulator.log; exit 1; fi
 if adb shell getprop sys.boot_completed 2>/dev/null | grep -q 1; then break; fi
 sleep 3
done
adb shell getprop sys.boot_completed | grep -q 1 || { cat emulator.log; exit 1; }
# sys.boot_completed can remain set while system_server is restarting. Wait
# for a stable package manager, window manager and SystemUI. SystemUI can crash while it changes the
# navigation bar, and a browser started meanwhile stays black.
wait_android() {
 local consecutive=0 ui='' last='' attempt
 for attempt in {1..90}; do
  ui=$(adb shell pidof com.android.systemui 2>/dev/null | tr -d '\r' || true)
  if [[ "$ui" != "$last" ]]; then consecutive=0; last=$ui; fi
  if [[ -n "$ui" ]] && adb shell pm path android 2>/dev/null | grep -q package: &&
     adb shell wm size 2>/dev/null | grep -q 'Physical size:' &&
     adb shell settings get global device_provisioned 2>/dev/null | grep -q 1; then
   consecutive=$((consecutive+1))
   if (( consecutive == 4 )); then return; fi
  else
   consecutive=0
  fi
  sleep 3
 done
 adb logcat -b crash -d -t 100
 return 1
}
wait_android
adb shell df -h /data
# The hosts' display cutouts: none, a notch, a hole in a corner.
cutout() {
 local overlay
 for overlay in tall corner double hole waterfall; do
  adb shell cmd overlay disable "com.android.internal.display.cutout.emulation.$overlay" >/dev/null 2>&1 || true
 done
 if [[ -n "$1" ]]; then adb shell cmd overlay enable "com.android.internal.display.cutout.emulation.$1"; fi
}
# Newer images can restart the framework during first boot. Retry only
# idempotent provisioning and retain the crash buffer on failure.
# On a slow machine Android says that its own bars do not respond, over the page and every control in it.
provision() {
 local attempt
 for attempt in {1..4}; do
  if adb shell wm dismiss-keyguard &&
     adb shell settings put system screen_off_timeout 2147483647 &&
     adb shell settings put secure show_ime_with_hard_keyboard 1 &&
     adb shell settings put global hide_error_dialogs 1 &&
     adb shell settings put secure anr_show_background 0 &&
     # No rotate button in the navigation bar, and no autofill or spelling offers over the keyboard.
     adb shell settings put secure show_rotation_suggestions 0 &&
     adb shell settings put secure autofill_service null &&
     adb shell settings put secure spell_checker_enabled 0 &&
     # Windows open and close at once. The animator scale stays: browsers read it as reduced motion.
     adb shell settings put global window_animation_scale 0 &&
     adb shell settings put global transition_animation_scale 0; then return; fi
  adb logcat -b crash -d -t 100 || true
  wait_android
 done
 return 1
}
provision
if [[ "$BROWSER" == chrome ]]; then
 # The store updates Chrome a few minutes after the first boot, which closes it mid-test and
 # replaces the version this Android release shipped with.
 adb shell pm disable-user --user 0 com.android.vending
fi
if [[ "$BROWSER" == chrome ]]; then
 adb shell pm path com.android.chrome | grep package:
elif [[ "$BROWSER" == samsung ]]; then
 # Samsung publishes no download of its own: the APK comes from APKMirror, which signs a link to it
 # for each visit, and is pinned here by the hash APKMirror shows for it.
 version=31.1.0.83 sum=fdc35e6f73ca4379d9a634f5bd67c9e8f0f6b44f505cd0f43d71628ee51090e1
 adb shell getprop ro.product.cpu.abilist | grep -q arm64-v8a || { echo "This image runs no ARM apps"; exit 1; }
 site=https://www.apkmirror.com
 page="$site/apk/samsung-electronics-co-ltd/samsung-internet-for-android/samsung-browser-${version//./-}-release/samsung-browser-${version//./-}-android-apk-download/"
 agent='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
 jar="$RUNNER_TEMP/apkmirror.jar"
 fetch() { curl -fsSL --retry 3 -A "$agent" -c "$jar" -b "$jar" "$@"; }
 fetch -e "$site/" "$page" -o "$RUNNER_TEMP/variant.html"
 key=$(grep -oE 'download/\?key=[0-9a-f]+' "$RUNNER_TEMP/variant.html" | head -n 1)
 fetch -e "$page" "$page$key" -o "$RUNNER_TEMP/download.html"
 file=$(grep -oE 'download\.php\?id=[0-9]+&(amp;)?key=[0-9a-f]+' "$RUNNER_TEMP/download.html" | head -n 1 | sed 's/&amp;/\&/')
 fetch -e "$page$key" "$site/wp-content/themes/APKMirror/$file" -o "$RUNNER_TEMP/samsung.apk"
 echo "$sum  $RUNNER_TEMP/samsung.apk" | sha256sum -c -
 export BROWSER_VERSION="$version"
 for attempt in {1..3}; do
  if adb install --no-streaming -r "$RUNNER_TEMP/samsung.apk"; then break; fi
  adb logcat -b crash -d -t 100 || true
  if (( attempt == 3 )); then exit 1; fi
  wait_android
 done
else
 # One Firefox per Android release, from 115, the oldest the app is built for, to the current one.
 # Mozilla publishes no checksums for these: each is pinned here.
 case "$API" in
  31) version=115.2.1 sum=f9e79b09c85608bd7165acab147174e16f3b3649ca32f13f0f5aa08ca5c2e487;;
  32) version=122.1.0 sum=32020dfb38323f770c29fef4a78433e0bee2f3aced6df682e15f4ed865e9610b;;
  33) version=128.0.3 sum=461e5f9ef4339d0ba488722cb4f960ae54dab3f4ac71ed3d3596317c78c9c005;;
  34) version=136.0.2 sum=6bd7bdc67b436fc9ef591c84da6f3ec6f4f3c45be5c921762ee8c511be651d08;;
  35) version=144.0.2 sum=bfdadc385fa9738ad43e945177b298ba041093e65d0fb8bf3c9ad67003c842de;;
  36) version=152.0.6 sum=c36035c9b88bdbf1a95a573b775da38978642b5c106fa532b8f584a9b5071804;;
  *) version=162.0.1 sum=2a7e00a2707a011310eb1ceca8b8557b72d423ddeace27fc0f98b3086081d33a;;
 esac
 curl -fsSL --retry 3 "https://archive.mozilla.org/pub/fenix/releases/$version/android/fenix-$version-android-x86_64/fenix-$version.multi.android-x86_64.apk" -o "$RUNNER_TEMP/firefox.apk"
 echo "$sum  $RUNNER_TEMP/firefox.apk" | sha256sum -c -
 export BROWSER_VERSION="$version"
 for attempt in {1..3}; do
  if adb install --no-streaming -r "$RUNNER_TEMP/firefox.apk"; then break; fi
  adb logcat -b crash -d -t 100 || true
  if (( attempt == 3 )); then exit 1; fi
  wait_android
 done
fi
# The browsers' own offers are turned off before they start, not answered over the page. What is left
# is caught by the checks, which name any browser window they find.
case "$BROWSER" in
 chrome) pkg=com.android.chrome;;
 samsung) pkg=com.sec.android.app.sbrowser;;
 *) pkg=org.mozilla.firefox;;
esac
# A browser that is already the default never asks to become it.
adb shell cmd role add-role-holder android.app.role.BROWSER "$pkg" ||
 echo "::warning title=Popups::$pkg could not be made the default browser"
if [[ "$BROWSER" == samsung ]]; then
 # Samsung Internet reads its flags like Chrome, from its own file, as the debug app.
 adb shell "echo '_ --disable-help-ux' > /data/local/tmp/terrace-command-line"
 adb shell am set-debug-app --persistent "$pkg"
fi
# Chrome's offers to translate and to save passwords have no flag in every version, but obey its
# policies, which Android hands to apps through a device owner. The policies outlive clearing the
# app's data, which the driver does at every session. Without them the checks still run: the old
# answers to those offers stay, and say when they were needed.
policies() {
 # Google's sample device owner, pinned by the hash of its release.
 curl -fsSL --retry 3 "https://github.com/googlesamples/android-testdpc/releases/download/v9.0.12/TestDPC_9.0.12.apk" -o "$RUNNER_TEMP/testdpc.apk" &&
  echo "aad38c1f608b1c7289405c4e866977f5d231502643ce2e2401a7c305808f9c00  $RUNNER_TEMP/testdpc.apk" | sha256sum -c - &&
  adb install --no-streaming -r "$RUNNER_TEMP/testdpc.apk" &&
  adb shell dpm set-device-owner com.afwsamples.testdpc/.DeviceAdminReceiver &&
  adb shell dumpsys activity service com.afwsamples.testdpc set-app-restrictions "$pkg" \
   TranslateEnabled=false PasswordManagerEnabled=false PasswordLeakDetectionEnabled=false \
   AutofillAddressEnabled=false AutofillCreditCardEnabled=false BrowserSignin=0 \
   NTPContentSuggestionsEnabled=false PrivacySandboxPromptEnabled=false &&
  adb shell dumpsys activity service com.afwsamples.testdpc get-app-restrictions "$pkg"
}
if [[ "$BROWSER" == chrome ]]; then
 policies || echo "::warning title=Popups::Chrome's policies could not be set"
fi
status=0
i=0
for config in "${sizes[@]}"; do
 read -r size density <<< "$config"
 wait_android
 adb shell wm size "$size"
 adb shell wm density "$density"
 if (( i % 2 == 0 )); then mode=gestural; theme=no; else mode=threebutton; theme=yes; fi
 overlays=$(adb shell cmd overlay list | tr -d '\r')
 if ! grep -Fqx "[x] com.android.internal.systemui.navbar.$mode" <<< "$overlays"; then
  adb shell cmd overlay enable-exclusive --category "com.android.internal.systemui.navbar.$mode"
 fi
 adb shell cmd uimode night "$theme"
 case "$i" in 0) cutout '';; 1) cutout tall;; *) cutout corner;; esac
 echo "::group::$BROWSER $size $density $mode"
 case "$i:$BROWSER" in
  0:chrome) scale=1;;
  0:firefox) scale=1.15;;
  1:chrome) scale=1.3;;
  1:firefox) scale=1.5;;
  0:samsung) scale=1;;
  1:samsung) scale=1.3;;
  2:chrome) scale=0.85;;
  *) scale=2;;
 esac
 adb shell settings put system font_scale "$scale"
 export SCREEN="$size, ${density}dpi, $mode, text ×$scale" TURNED=$((i % 2))
 # A name of its own: wait_android and provision count with "attempt".
 for turn in 1 2; do
  # Allow Android to finish the configuration change before starting the browser.
  wait_android
  adb logcat -c || true
  result=0
  timeout --kill-after=60s 80m node mobile.ts "$BROWSER" || result=$?
  if (( result )); then
   adb logcat -b crash -d -t 400 >results/crash.log || true
   adb logcat -b all -d 2>/dev/null | grep -aE 'am_(kill|proc_died|crash|anr)|Force stopping|lowmemorykiller|Killing [0-9]+|Fatal signal|updatedPkg' | tail -n 200 >results/processes.log || true
  fi
  if (( result == 0 || turn == 2 || (result != 75 && result != 124) )); then break; fi
  echo "::warning title=Browser died::$BROWSER on Android $API at $size stopped. Running the device again."
  tail -n 20 results/processes.log || true
  mv results "device-$BROWSER-$size-died"
  # Whatever killed the browser may have taken the system's graphics with it: start the device anew.
  adb reboot || true
  adb wait-for-device || true
  for wait in {1..90}; do if adb shell getprop sys.boot_completed 2>/dev/null | grep -q 1; then break; fi; sleep 2; done
  wait_android
  provision
  adb shell wm size "$size"
  adb shell wm density "$density"
  adb shell am force-stop "$pkg"
 done
 if (( result )); then status=1; fi
 mv results "device-$BROWSER-$size"
 echo "::endgroup::"
 i=$((i+1))
done
exit "$status"
