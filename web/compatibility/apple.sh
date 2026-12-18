#!/usr/bin/env bash
set -euo pipefail
runtime="com.apple.CoreSimulator.SimRuntime.iOS-${VERSION//./-}"
available() {
 xcrun simctl list runtimes -j | jq -e --arg runtime "$runtime" '.runtimes[] | select(.identifier == $runtime and .isAvailable)'
}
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
  bundle=$(find "$RUNNER_TEMP/expanded" -name '*.simruntime' -type d -print -quit)
  test -n "$bundle"
  sudo mkdir -p /Library/Developer/CoreSimulator/Profiles/Runtimes
  sudo mv "$bundle" /Library/Developer/CoreSimulator/Profiles/Runtimes/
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
 xcrun simctl ui "$UDID" appearance "$([[ "$DEVICE" == *Pro* ]] && echo dark || echo light)"
 if ! node webdriver.js ios; then status=1; fi
 mv results "device-$UDID"
 xcrun simctl shutdown "$UDID"
 xcrun simctl delete "$UDID"
 echo "::endgroup::"
done < <(jq -r '.[]' <<< "$DEVICES")
exit "$status"
