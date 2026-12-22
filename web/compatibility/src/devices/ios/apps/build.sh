#!/usr/bin/env bash
# Builds one in-app browser test app for the simulator: apps/<name>/main.swift into <out>/<name>.app,
# ad hoc signed with get-task-allow (its web content is inspectable on every iOS, not only from 16.4).
# One Swift file needs no Xcode project: swiftc compiles it, and the bundle is a folder with its
# Info.plist. Prints the app's path last. Usage: build.sh <WKWebView|SFSafariViewController> <out>
set -euo pipefail
name="$1"
out="$2"
here="$(cd "$(dirname "$0")" && pwd)"
case "$name" in
 WKWebView) bundle=ci.compat.wkwebview; scheme=ci-wkwebview ;;
 SFSafariViewController) bundle=ci.compat.sfsafariviewcontroller; scheme=ci-sfsafariviewcontroller ;;
 *) echo "No test app named $name" >&2; exit 64 ;;
esac
app="$out/$name.app"
rm -rf "$app"
mkdir -p "$app"
sdk="$(xcrun --sdk iphonesimulator --show-sdk-path)"
# The simulator runs the host's architecture.
arch="$(uname -m)"
# Swift libraries the app carries itself are found through @rpath in its Frameworks folder, as in an
# app Xcode builds.
xcrun --sdk iphonesimulator swiftc -swift-version 5 -O -module-name "$name" \
 -target "$arch-apple-ios15.0-simulator" -sdk "$sdk" \
 -Xlinker -rpath -Xlinker @executable_path/Frameworks \
 -o "$app/$name" "$here/$name/main.swift"
# What the executable loads, and the system and SDK it is built for: the first thing to read when the
# app does not start (CI: it never did, on iOS 15.5 or 27.2). On stderr: stdout's last line is the app.
{
 echo "$name links:"
 xcrun otool -L "$app/$name"
 xcrun vtool -show-build "$app/$name"
} >&2
# A Swift library the executable takes from the app (@rpath) is not on the simulator: Xcode copies it
# from the toolchain into the app (its CopySwiftLibs step), and so is it here. Swift 6.2 has such a
# library for systems before 26, which have no Span (libswiftCompatibilitySpan.dylib, in the
# toolchain only: Apple Developer Forums 817488); a raw swiftc build copies nothing, and dyld would
# stop the app at launch ("Library not loaded: @rpath/...").
toolchain="$(dirname "$(dirname "$(xcrun --find swiftc)")")"
for lib in $(xcrun otool -L "$app/$name" | awk '$1 ~ /^@rpath\/libswift/ { sub("@rpath/", "", $1); print $1 }'); do
 found="$(find "$toolchain/lib" -path "*/iphonesimulator/$lib" -print -quit)"
 if [ -z "$found" ]; then
  echo "$name loads @rpath/$lib, which $toolchain/lib has for no simulator" >&2
  exit 1
 fi
 mkdir -p "$app/Frameworks"
 cp "$found" "$app/Frameworks/"
 codesign --force --sign - --timestamp=none "$app/Frameworks/$lib"
 echo "$name carries $found" >&2
done
plist="$app/Info.plist"
cat >"$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
 <key>CFBundleIdentifier</key><string>$bundle</string>
 <key>CFBundleExecutable</key><string>$name</string>
 <key>CFBundleName</key><string>$name</string>
 <key>CFBundleDisplayName</key><string>$name</string>
 <key>CFBundlePackageType</key><string>APPL</string>
 <key>CFBundleShortVersionString</key><string>1.0</string>
 <key>CFBundleVersion</key><string>1</string>
 <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
 <key>CFBundleSupportedPlatforms</key><array><string>iPhoneSimulator</string></array>
 <key>DTPlatformName</key><string>iphonesimulator</string>
 <key>MinimumOSVersion</key><string>15.0</string>
 <key>UIDeviceFamily</key><array><integer>1</integer><integer>2</integer></array>
 <key>UILaunchScreen</key><dict/>
 <key>UIRequiresFullScreen</key><false/>
 <key>UISupportedInterfaceOrientations</key><array>
  <string>UIInterfaceOrientationPortrait</string>
  <string>UIInterfaceOrientationLandscapeLeft</string>
  <string>UIInterfaceOrientationLandscapeRight</string>
 </array>
 <key>UISupportedInterfaceOrientations~ipad</key><array>
  <string>UIInterfaceOrientationPortrait</string>
  <string>UIInterfaceOrientationPortraitUpsideDown</string>
  <string>UIInterfaceOrientationLandscapeLeft</string>
  <string>UIInterfaceOrientationLandscapeRight</string>
 </array>
 <key>UIApplicationSceneManifest</key><dict>
  <key>UIApplicationSupportsMultipleScenes</key><false/>
 </dict>
 <key>CFBundleURLTypes</key><array><dict>
  <key>CFBundleURLName</key><string>$bundle</string>
  <key>CFBundleURLSchemes</key><array><string>$scheme</string></array>
 </dict></array>
 <!-- The site is served over plain HTTP on loopback. -->
 <key>NSAppTransportSecurity</key><dict>
  <key>NSAllowsArbitraryLoads</key><true/>
  <key>NSAllowsLocalNetworking</key><true/>
 </dict>
</dict>
</plist>
EOF
plutil -lint "$plist" >/dev/null
entitlements="$out/$name.entitlements"
cat >"$entitlements" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>get-task-allow</key><true/></dict></plist>
EOF
codesign --force --sign - --entitlements "$entitlements" --timestamp=none "$app"
echo "$app"
