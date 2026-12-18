#!/usr/bin/env bash
set -euo pipefail
mkdir -p results
wait_server() {
 for attempt in {1..60}; do
  if curl -sf "$1/status" >/dev/null; then return; fi
  sleep 1
 done
 cat driver.log
 exit 1
}
case "$KIND" in
 desktop|sweep)
 if [[ "$BROWSER" == safari ]]; then
  sudo safaridriver --enable
  safaridriver -p 4444 >driver.log 2>&1 &
  wait_server http://127.0.0.1:4444
  node webdriver.js safari
 else
  npx --no-install playwright install --with-deps "$BROWSER"
  if [[ "$KIND" == sweep ]]; then node desktop.js "$BROWSER" "$SHARD" "$COUNT"
  else node desktop.js "$BROWSER"; fi
 fi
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
