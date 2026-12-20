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
  # The last of that release: of its extended line where there is one. Folder names sort by version.
  release=$(curl -fsSL https://archive.mozilla.org/pub/firefox/releases/ | grep -oE ">${OLD}\.[0-9.]*(esr)?/<" | tr -d '<>/' | sort -V | awk '/esr$/ {e=$0} {l=$0} END {print (e ? e : l)}')
  test -n "$release"
  curl -fsSL --retry 3 "https://archive.mozilla.org/pub/firefox/releases/$release/SHA256SUMS" -o sums
  local file
  file=$(grep -oE " linux-x86_64/en-US/firefox-${release}\.tar\.(bz2|xz)$" sums | tr -d ' ')
  curl -fsSL --retry 3 "https://archive.mozilla.org/pub/firefox/releases/$release/$file" -o "${file##*/}"
  echo "$(grep " $file\$" sums | cut -d' ' -f1)  ${file##*/}" | sha256sum -c -
  tar xf "${file##*/}"
  # Each geckodriver supports Firefox from some release on.
  local gecko=0.36.0
  if (( OLD < 102 )); then gecko=0.31.0; elif (( OLD < 115 )); then gecko=0.33.0; elif (( OLD < 128 )); then gecko=0.35.0; fi
  curl -fsSL --retry 3 "https://github.com/mozilla/geckodriver/releases/download/v$gecko/geckodriver-v$gecko-linux64.tar.gz" | tar xz
  export OLD_BROWSER="$dir/firefox/firefox" OLD_DRIVER="$dir/geckodriver"
 elif [[ "$BROWSER" == msedge ]]; then
  # Microsoft keeps the releases of Edge for Linux in its package repository, with their drivers.
  local pool='https://packages.microsoft.com/repos/edge/pool/main/m/microsoft-edge-stable' deb version
  deb=$(curl -fsSL "$pool/" | grep -oE "microsoft-edge-stable_${OLD}\.[0-9.]+-1_amd64\.deb" | sort -Vu | tail -n 1)
  test -n "$deb"
  version=${deb#microsoft-edge-stable_}; version=${version%-1_amd64.deb}
  curl -fsSL --retry 3 "$pool/$deb" -o edge.deb
  dpkg-deb -x edge.deb edge
  curl -fsSL --retry 3 "https://msedgedriver.microsoft.com/$version/edgedriver_linux64.zip" -o driver.zip
  unzip -q driver.zip -d edgedriver
  export OLD_BROWSER="$dir/edge/opt/microsoft/msedge/msedge" OLD_DRIVER="$dir/edgedriver/msedgedriver"
 elif (( OLD < 113 )); then
  # Before Chrome for Testing: the Chromium snapshots at the point each release branched.
  local base
  base=$(curl -fsSL "https://chromiumdash.appspot.com/fetch_milestones?mstone=$OLD" | jq -er '.[0].chromium_main_branch_position')
  local root='https://storage.googleapis.com/chromium-browser-snapshots/Linux_x64' at=''
  for (( position=base; position<base+80; position++ )); do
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
# Brave, Vivaldi and Opera from their makers' repositories, with the chromedriver of the Chromium each
# is built on. They report their own versions, so the engine's is read from the running browser.
fetch_other() {
 local key repo pkg bin
 case "$BROWSER" in
  brave) key=https://brave-browser-apt-release.s3.brave.com/brave-browser-archive-keyring.gpg; repo='https://brave-browser-apt-release.s3.brave.com/ stable main'; pkg=brave-browser; bin=/usr/bin/brave-browser;;
  vivaldi) key=https://repo.vivaldi.com/archive/linux_signing_key.pub; repo='https://repo.vivaldi.com/archive/deb/ stable main'; pkg=vivaldi-stable; bin=/usr/bin/vivaldi-stable;;
  opera) key=https://deb.opera.com/archive.key; repo='https://deb.opera.com/opera-stable/ stable non-free'; pkg=opera-stable; bin=/usr/bin/opera;;
  *) exit 1;;
 esac
 curl -fsSL --retry 3 "$key" -o key
 if grep -q 'BEGIN PGP' key; then gpg --dearmor <key >keyring.gpg; else cp key keyring.gpg; fi
 sudo install -m 644 keyring.gpg "/usr/share/keyrings/$BROWSER.gpg"
 echo "deb [arch=amd64 signed-by=/usr/share/keyrings/$BROWSER.gpg] $repo" | sudo tee "/etc/apt/sources.list.d/$BROWSER.list" >/dev/null
 # Opera's package asks whether to add its repository again: it is there already.
 echo 'opera-stable opera-stable/add-deb-source boolean false' | sudo debconf-set-selections
 sudo apt-get update -qq
 # Opera reads GNOME's desktop settings as it starts and aborts where their schemas are missing.
 sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$pkg" gsettings-desktop-schemas >/dev/null
 "$bin" --version || true
 # On the virtual screen, as the checks run it: Opera has no headless mode.
 xvfb-run -a "$bin" --no-sandbox --no-first-run --no-default-browser-check --user-data-dir="$RUNNER_TEMP/probe-profile" --remote-debugging-address=127.0.0.1 --remote-debugging-port=9333 about:blank >probe.log 2>&1 &
 local engine='' version
 for attempt in {1..90}; do
  engine=$(curl -fsS http://127.0.0.1:9333/json/version 2>/dev/null | jq -r '."User-Agent" // ."Browser"' | grep -oE '(Chrome|Chromium)/[0-9]+' | head -n 1 | cut -d/ -f2 || true)
  if [[ -n "$engine" ]]; then break; fi
  sleep 1
 done
 pkill -f 'remote-debugging-port=9333' || true
 if [[ -z "$engine" ]]; then
  # The browser's own version names no engine: say why it never answered.
  tail -n 40 probe.log
  curl -sS http://127.0.0.1:9333/json/version || true
  exit 1
 fi
 version=$(curl -fsSL https://googlechromelabs.github.io/chrome-for-testing/latest-versions-per-milestone.json | jq -er --arg m "$engine" '.milestones[$m].version')
 curl -fsSL --retry 3 "https://storage.googleapis.com/chrome-for-testing-public/$version/linux64/chromedriver-linux64.zip" -o chromedriver.zip
 unzip -q -o chromedriver.zip -d "$RUNNER_TEMP"
 export OLD_BROWSER="$bin" OLD_DRIVER="$RUNNER_TEMP/chromedriver-linux64/chromedriver" OLD_VERSION="$engine"
 export LABEL="$BROWSER" LABEL_VERSION="$("$bin" --version | grep -oE '[0-9]+(\.[0-9]+)+' | head -n 1)"
 echo "$BROWSER $LABEL_VERSION on Chromium $engine"
}
# The browsers' own offers (translate, save a password, sign in, become the default, what is new) are
# turned off by policy before any profile exists, not answered over the page. Each build reads its
# own folder; a browser ignores the policies it does not know.
policies() {
 local chromium='{"TranslateEnabled":false,"PasswordManagerEnabled":false,"PasswordLeakDetectionEnabled":false,"AutofillAddressEnabled":false,"AutofillCreditCardEnabled":false,"DefaultNotificationsSetting":2,"BrowserSignin":0,"SyncDisabled":true,"DefaultBrowserSettingEnabled":false,"MetricsReportingEnabled":false,"PrivacySandboxPromptEnabled":false,"PromotionsEnabled":false,"HideFirstRunExperience":true,"HubsSidebarEnabled":false,"ShowRecommendationsEnabled":false,"PromotionalTabsEnabled":false,"EdgeShoppingAssistantEnabled":false,"ShowMicrosoftRewards":false,"NonRemovableProfileEnabled":false,"DefaultBrowserSettingsCampaignEnabled":false,"BraveRewardsDisabled":true,"BraveWalletDisabled":true,"BraveVPNDisabled":true,"TorDisabled":true,"BraveAIChatEnabled":false}'
 local firefox='{"policies":{"UserMessaging":{"WhatsNew":false,"FeatureRecommendations":false,"ExtensionRecommendations":false,"SkipOnboarding":true,"MoreFromMozilla":false},"DisableTelemetry":true,"OverrideFirstRunPage":"","OverridePostUpdatePage":"","PasswordManagerEnabled":false,"OfferToSaveLogins":false}}'
 local dir
 case "$RUNNER_OS" in
  Linux)
   for dir in /etc/opt/chrome /etc/opt/chrome_for_testing /etc/chromium /etc/opt/edge /etc/brave /etc/opera; do
    sudo mkdir -p "$dir/policies/managed"
    echo "$chromium" | sudo tee "$dir/policies/managed/ci.json" >/dev/null
   done
   sudo mkdir -p /etc/firefox/policies
   echo "$firefox" | sudo tee /etc/firefox/policies/policies.json >/dev/null
   if [[ -n "${OLD_BROWSER:-}" && "$BROWSER" == firefox ]]; then
    mkdir -p "$(dirname "$OLD_BROWSER")/distribution"
    echo "$firefox" >"$(dirname "$OLD_BROWSER")/distribution/policies.json"
   fi
   ;;
  macOS)
   local domain
   for domain in com.google.Chrome com.microsoft.Edge; do
    jq -r 'to_entries[] | "\(.key) \(.value | type) \(.value)"' <<< "$chromium" | tr -d '\r' | while read -r key type value; do
     case "$type" in boolean) flag=-bool;; *) flag=-int;; esac
     sudo defaults write "/Library/Managed Preferences/$domain" "$key" "$flag" "$value"
    done
   done
   sudo killall cfprefsd || true
   if [[ -d /Applications/Firefox.app ]]; then
    sudo mkdir -p /Applications/Firefox.app/Contents/Resources/distribution
    echo "$firefox" | sudo tee /Applications/Firefox.app/Contents/Resources/distribution/policies.json >/dev/null
   fi
   ;;
  Windows)
   local key
   for key in 'HKLM\SOFTWARE\Policies\Google\Chrome' 'HKLM\SOFTWARE\Policies\Microsoft\Edge'; do
    jq -r 'to_entries[] | "\(.key) \(if .value == true then 1 elif .value == false then 0 else .value end)"' <<< "$chromium" | tr -d '\r' | while read -r name value; do
     MSYS_NO_PATHCONV=1 reg add "$key" /v "$name" /t REG_DWORD /d "$value" /f >/dev/null
    done
   done
   dir='/c/Program Files/Mozilla Firefox'
   if [[ -d "$dir" ]]; then mkdir -p "$dir/distribution"; echo "$firefox" >"$dir/distribution/policies.json"; fi
   ;;
 esac
}
case "$KIND" in
 desktop|sweep|old|other)
 export HEADLESS=0
 if [[ "$RUNNER_OS" == Linux ]]; then
  sudo apt-get update -qq
  # The last one for Firefox 115, which newer systems no longer come with.
  sudo apt-get install -y -qq xvfb libdbus-glib-1-2 >/dev/null
  # Firefox plays H.264 through the system's FFmpeg, which runner images need not have.
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$(apt-cache search --names-only '^libavcodec[0-9]+$' | cut -d' ' -f1 | head -n 1)" >/dev/null
  # Ubuntu forbids the sandbox of browsers it did not install.
  sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0 || true
 fi
 if [[ "$KIND" == old ]]; then fetch_old; fi
 if [[ "$KIND" == other ]]; then fetch_other; BROWSER=chrome; fi
 policies
 if [[ "$BROWSER" == safari ]]; then sudo safaridriver --enable; fi
 if [[ "$KIND" == sweep ]]; then on_screen node sweep.ts "$BROWSER" "$SHARD" "$COUNT"
 else RECORD=1 on_screen node desktop.ts "$BROWSER"; fi
 ;;
 ios|android)
 if [[ "$KIND" == android ]]; then
  sudo chmod 666 /dev/kvm
  if [[ "$BROWSER" == firefox || "$BROWSER" == samsung ]]; then exec bash android.sh; fi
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
