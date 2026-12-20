#!/usr/bin/env bash
# Builds Firefox for iOS (the Fennec scheme, bundle org.mozilla.ios.Fennec) for the simulator from a
# release tag, as Mozilla's README describes: bootstrap.sh, then xcodebuild. Mozilla publishes no
# simulator build, so it is built from source; an <out> that already holds this tag's build is reused.
# Built once in a job of its own on the image with the tag's Xcode, it is handed to the iOS jobs as an
# artifact (provision.ts reads MYBICOCCA_FIREFOX_APP). Its tabs' web views
# are inspectable (Tab.swift sets isInspectable from iOS 16.4; the ad hoc "Sign to Run Locally"
# signature adds get-task-allow for older runtimes). Prints the app's path last.
# Usage: firefox.sh <tag> <out> <Xcode.app>
set -euo pipefail
tag="$1"
out="$2"
xcode="$3"
app="$out/Fennec.app"
if [[ -d "$app" && "$(cat "$out/Fennec.tag" 2>/dev/null)" == "$tag" ]]; then
 echo "$app"
 exit 0
fi
if [[ ! -d "$xcode" ]]; then
 echo "Firefox $tag builds with $xcode, which this runner does not have:" >&2
 ls -d /Applications/Xcode*.app >&2 || true
 exit 1
fi
# Only for this build: the job's own Xcode stays selected for WDA and the simulator.
export DEVELOPER_DIR="$xcode/Contents/Developer"
src="${RUNNER_TEMP:-/tmp}/firefox-ios-$tag"
if [[ ! -d "$src/.git" ]]; then
 rm -rf "$src"
 git clone --depth 1 --branch "$tag" https://github.com/mozilla-mobile/firefox-ios.git "$src"
fi
cd "$src"
sh ./bootstrap.sh
derived="$src/derived"
# Macros and package plugins are trusted by flag: no one is there to press Trust & Enable. Mozilla's
# own CI (bitrise/common.yml, skip_macro_validation) also turns the macro fingerprint check off.
defaults write com.apple.dt.Xcode IDESkipMacroFingerprintValidation -bool YES
# For the Apple silicon simulator only, as Mozilla builds it (bitrise/pull-requests.yml:
# ONLY_ACTIVE_ARCH=YES on an arm64 simulator). A generic destination otherwise builds x86_64 as well,
# and the macros' swift-syntax (prebuilt by Xcode for the host's architecture) has no x86_64 modules:
# "Unable to resolve module dependency: 'SwiftSyntax'" in ModifiedCopyMacros. The iOS jobs that run
# it are on Apple silicon (matrix.ts: the newest iOS, on xcode-27).
xcodebuild build \
 -project firefox-ios/Client.xcodeproj \
 -scheme Fennec \
 -sdk iphonesimulator \
 -destination 'generic/platform=iOS Simulator' \
 -derivedDataPath "$derived" \
 -skipMacroValidation \
 -skipPackagePluginValidation \
 ARCHS=arm64 ONLY_ACTIVE_ARCH=YES \
 CODE_SIGN_IDENTITY=- CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM= PROVISIONING_PROFILE_SPECIFIER= \
 COMPILER_INDEX_STORE_ENABLE=NO \
 -quiet
built=""
while IFS= read -r candidate; do
 if [[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$candidate/Info.plist" 2>/dev/null)" == org.mozilla.ios.Fennec ]]; then
  built="$candidate"
  break
 fi
done < <(find "$derived/Build/Products" -maxdepth 2 -type d -name '*.app' -path '*iphonesimulator*')
if [[ -z "$built" ]]; then
 echo "The build left no org.mozilla.ios.Fennec app under $derived/Build/Products" >&2
 exit 1
fi
mkdir -p "$out"
rm -rf "$app"
cp -R "$built" "$app"
echo "$tag" >"$out/Fennec.tag"
echo "$app"
