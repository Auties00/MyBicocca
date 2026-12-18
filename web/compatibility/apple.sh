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
status=0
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
 xcrun simctl ui "$UDID" appearance "$([[ "$DEVICE" == *Pro* ]] && echo dark || echo light)"
 for attempt in 1 2; do
  result=0
  node webdriver.js ios || result=$?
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
