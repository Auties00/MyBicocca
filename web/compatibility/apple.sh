#!/usr/bin/env bash
set -euo pipefail
runtime="com.apple.CoreSimulator.SimRuntime.iOS-${VERSION//./-}"
available() {
 xcrun simctl list runtimes -j | jq -e --arg runtime "$runtime" '.runtimes[] | select(.identifier == $runtime and .isAvailable)'
}
# WDA built with Xcode 16.4 repeatedly fails to attach on iOS 16.4.
if [[ "$VERSION" == 16.4 ]]; then
 xcode=/Applications/Xcode_16.2.app
 if [[ -d "$xcode" ]]; then
  sudo xcode-select --switch "$xcode/Contents/Developer"
  # actool needs a simulator matching its own SDK to compile WDA's icons. CoreSimulator restarts
  # after the switch and refuses connections for a moment.
  for attempt in {1..5}; do
   xcrun simctl list runtimes >/dev/null || true
   if xcodebuild -downloadPlatform iOS -buildVersion 18.2; then break; fi
   if (( attempt == 5 )); then exit 1; fi
   sleep 20
  done
 fi
fi
xcodebuild -version
if ! available; then
 if [[ "$VERSION" == 15.5 ]]; then
  # Apple's older runtime is a package, not an Xcode platform disk image.
  dmg="$RUNNER_TEMP/ios15.dmg"
  mount="$RUNNER_TEMP/ios15"
  curl -fL --retry 3 'https://devimages-cdn.apple.com/downloads/xcode/simulators/com.apple.pkg.iPhoneSimulatorSDK15_5-15.5.1.1653527639.dmg' -o "$dmg"
  hdiutil attach "$dmg" -readonly -nobrowse -mountpoint "$mount"
  pkgutil --check-signature "$mount"/*.pkg
  pkgutil --expand-full "$mount"/*.pkg "$RUNNER_TEMP/expanded"
  hdiutil detach "$mount"
  # This legacy pkg stores the bundle contents directly under Payload.
  # Locate the runtime by its layout rather than relying on a filename.
  root=$(find "$RUNNER_TEMP/expanded" -type d -path '*/Contents/Resources/RuntimeRoot' -print -quit)
  if [[ -z "$root" ]]; then
   find "$RUNNER_TEMP/expanded" -maxdepth 3 -type d
   exit 1
  fi
  bundle="${root%/Contents/Resources/RuntimeRoot}"
  test -f "$bundle/Contents/Info.plist"
  runtimes=/Library/Developer/CoreSimulator/Profiles/Runtimes
  sudo mkdir -p "$runtimes"
  sudo mv "$bundle" "$runtimes/iOS $VERSION.simruntime"
  for attempt in {1..30}; do
   if available; then break; fi
   sleep 2
  done
  xcrun simctl list runtimes
 else
  xcodebuild -downloadPlatform iOS -buildVersion "$VERSION"
 fi
 available
fi
# Compile once per runner, outside the WebDriver session startup timeout.
export WDA_BUILD="$RUNNER_TEMP/wda"
project="$HOME/.appium/node_modules/appium-xcuitest-driver/node_modules/appium-webdriveragent/WebDriverAgent.xcodeproj"
xcodebuild build-for-testing -project "$project" -scheme WebDriverAgentRunner -derivedDataPath "$WDA_BUILD" -destination 'generic/platform=iOS Simulator' -quiet
# What Safari leaves when a page kills it. Without this a crash is only a blank screen.
crashes() {
 mkdir -p "$1/crashes"
 find "$HOME/Library/Logs/DiagnosticReports" -type f -newer "$RUNNER_TEMP/started" \( -iname '*webkit*' -o -iname '*safari*' -o -iname '*SimMetal*' -o -iname '*MTLSim*' \) -exec cp {} "$1/crashes/" \; 2>/dev/null || true
 # The host's stand-in for the GPU, whose loss takes Safari's graphics process with it.
 log show --last 3m --style compact --predicate 'process CONTAINS "SimMetalHost"' 2>/dev/null | tail -n 300 >"$1/crashes/simmetalhost.log" || true
 xcrun simctl spawn "$UDID" log show --last 3m --style compact --predicate 'process CONTAINS "WebKit" OR process == "MobileSafari"' 2>/dev/null | grep -iE 'crash|terminat|exceeded|jetsam|context lost|GPU process|fault' | tail -n 300 >"$1/crashes/webkit.log" || true
}
status=0
# Each job's first device: alternating across the jobs of a family.
turned=${TURN:-0}
while IFS= read -r DEVICE; do
 echo "::group::$DEVICE"
 export DEVICE
 type=$(xcrun simctl list devicetypes -j | jq -er --arg name "$DEVICE" '.devicetypes[]|select(.name==$name)|.identifier')
 UDID=$(xcrun simctl create "CI $DEVICE" "$type" "$runtime")
 export UDID
 xcrun simctl boot "$UDID"
 xcrun simctl bootstatus "$UDID" -b
 # Wait until SpringBoard accepts app launches before starting XCTest.
 xcrun simctl launch "$UDID" com.apple.mobilesafari
 # Safari's sheets that offer to save or suggest a password, and the keyboard's introduction to
 # sliding, are turned off before Safari starts again rather than answered over the page.
 xcrun simctl terminate "$UDID" com.apple.mobilesafari || true
 xcrun simctl spawn "$UDID" defaults write com.apple.WebUI AutoFillPasswords -bool NO
 xcrun simctl spawn "$UDID" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool YES
 xcrun simctl launch "$UDID" com.apple.mobilesafari
 xcrun simctl ui "$UDID" appearance "$([[ "$DEVICE" == *Pro* ]] && echo dark || echo light)"
 # A larger system text on every second device.
 text=$([[ $turned == 1 ]] && echo accessibility-medium || echo large)
 xcrun simctl ui "$UDID" content_size "$text" || true
 export TURNED=$turned SCREEN="$([[ "$DEVICE" == *Pro* ]] && echo dark || echo light), text $text"
 turned=$((1 - turned))
 for attempt in 1 2; do
  result=0
  touch "$RUNNER_TEMP/started"
  node mobile.ts ios || result=$?
  if (( result )); then crashes results; fi
  if (( result != 75 || attempt == 2 )); then break; fi
  echo "::warning title=Browser died::Safari on $DEVICE, iOS $VERSION stopped. Running the device again."
  mv results "device-$UDID-died"
  xcrun simctl terminate "$UDID" com.apple.mobilesafari || true
  xcrun simctl shutdown "$UDID"
  xcrun simctl boot "$UDID"
  xcrun simctl bootstatus "$UDID" -b
  xcrun simctl launch "$UDID" com.apple.mobilesafari
 done
 if (( result )); then status=1; fi
 mv results "device-$UDID"
 xcrun simctl shutdown "$UDID"
 xcrun simctl delete "$UDID"
 echo "::endgroup::"
done < <(jq -r '.[]' <<< "$DEVICES")
exit "$status"
