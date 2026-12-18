#!/usr/bin/env bash
set -euo pipefail
wait_server() {
 for attempt in {1..60}; do
  if curl -sf "$1/status" >/dev/null; then return; fi
  sleep 1
 done
 cat driver.log
 exit 1
}
# Linux runners have no screen. The browsers and the recording share a virtual one.
on_screen() {
 if [[ "$RUNNER_OS" == Linux ]]; then xvfb-run -a -s '-screen 0 1440x1000x24' "$@"; else "$@"; fi
}
fetch_old() {
 local dir="$RUNNER_TEMP/old"
 mkdir -p "$dir"
 cd "$dir"
 if [[ "$BROWSER" == firefox ]]; then
  local release
  # The last of that long-term line. The folder names sort by version.
  release=$(curl -fsSL https://archive.mozilla.org/pub/firefox/releases/ | grep -oE "${OLD}\.[0-9]+\.[0-9]+esr/" | tr -d / | sort -Vu | tail -n 1)
  test -n "$release"
  curl -fsSL --retry 3 "https://archive.mozilla.org/pub/firefox/releases/$release/SHA256SUMS" -o sums
  local file
  file=$(grep -oE " linux-x86_64/en-US/firefox-${release}\.tar\.(bz2|xz)$" sums | tr -d ' ')
  curl -fsSL --retry 3 "https://archive.mozilla.org/pub/firefox/releases/$release/$file" -o "${file##*/}"
  echo "$(grep " $file\$" sums | cut -d' ' -f1)  ${file##*/}" | sha256sum -c -
  tar xf "${file##*/}"
  export OLD_BROWSER="$dir/firefox/firefox" OLD_DRIVER=unused
 elif (( OLD < 113 )); then
  # Before Chrome for Testing: the Chromium snapshots at the point each release branched.
  local base
  case "$OLD" in 91) base=870763;; 100) base=972766;; *) exit 1;; esac
  local root='https://storage.googleapis.com/chromium-browser-snapshots/Linux_x64' at=''
  for (( position=base; position<base+60; position++ )); do
   if curl -fsI "$root/$position/chrome-linux.zip" >/dev/null && curl -fsI "$root/$position/chromedriver_linux64.zip" >/dev/null; then at=$position; break; fi
  done
  test -n "$at"
  for file in chrome-linux chromedriver_linux64; do curl -fsSL --retry 3 "$root/$at/$file.zip" -o "$file.zip"; unzip -q "$file.zip"; done
  export OLD_BROWSER="$dir/chrome-linux/chrome" OLD_DRIVER="$dir/chromedriver_linux64/chromedriver"
 else
  local version
  version=$(curl -fsSL https://googlechromelabs.github.io/chrome-for-testing/latest-versions-per-milestone.json | jq -er --arg m "$OLD" '.milestones[$m].version')
  for file in chrome chromedriver; do curl -fsSL --retry 3 "https://storage.googleapis.com/chrome-for-testing-public/$version/linux64/$file-linux64.zip" -o "$file.zip"; unzip -q "$file.zip"; done
  export OLD_BROWSER="$dir/chrome-linux64/chrome" OLD_DRIVER="$dir/chromedriver-linux64/chromedriver"
 fi
 export OLD_VERSION="$OLD"
 "$OLD_BROWSER" --version
 cd - >/dev/null
}
case "$KIND" in
 desktop|sweep|old)
 export HEADLESS=0
 if [[ "$RUNNER_OS" == Linux ]]; then
  sudo apt-get update -qq
  # The last one for Firefox 115, which newer systems no longer come with.
  sudo apt-get install -y -qq xvfb libdbus-glib-1-2 >/dev/null
  # Ubuntu forbids the sandbox of browsers it did not install.
  sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0 || true
 fi
 if [[ "$KIND" == old ]]; then fetch_old; fi
 if [[ "$BROWSER" == safari ]]; then sudo safaridriver --enable; fi
 if [[ "$KIND" == sweep ]]; then on_screen node sweep.js "$BROWSER" "$SHARD" "$COUNT"
 else RECORD=1 on_screen node desktop.js "$BROWSER"; fi
 ;;
 ios|android)
 if [[ "$KIND" == android ]]; then
  sudo chmod 666 /dev/kvm
  if [[ "$BROWSER" == firefox ]]; then exec bash android.sh; fi
 fi
 npm install -g appium@4.1.0
 if [[ "$KIND" == ios ]]; then
  appium driver install xcuitest@13.11.1
 else
  appium driver install uiautomator2@10.8.7
 fi
 appium --address 127.0.0.1 --allow-insecure uiautomator2:chromedriver_autodownload >driver.log 2>&1 &
 wait_server http://127.0.0.1:4723
 if [[ "$KIND" == ios ]]; then bash apple.sh; else bash android.sh; fi
 ;;
 *) exit 1;;
esac
