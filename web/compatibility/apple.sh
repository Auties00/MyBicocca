#!/usr/bin/env bash
set -euo pipefail
runtime="com.apple.CoreSimulator.SimRuntime.iOS-${VERSION//./-}"
available() {
 xcrun simctl list runtimes -j | jq -e --arg runtime "$runtime" '.runtimes[] | select(.identifier == $runtime and .isAvailable)'
}
xcodebuild -version
if ! available; then
 xcodebuild -downloadPlatform iOS -buildVersion "$VERSION"
 available
fi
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
 echo "::endgroup::"
done < <(jq -r '.[]' <<< "$DEVICES")
exit "$status"
