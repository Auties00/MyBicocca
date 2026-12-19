# Web compatibility

Opens the whole web app in real browsers: every page, every dialog, sheet and menu, and what a student does from one end to the other. Web App runs it on every pull request and push, always in full. A pull request from this repository gets a comment with a table per platform, what failed, and a film of each device.

One tool drives everything: [WebdriverIO](https://webdriver.io), through each browser's own driver on desktop and through Appium on phones.

## Files

| File                      | What it holds                                                                     |
| ------------------------- | --------------------------------------------------------------------------------- |
| `matrix.js`               | Every job: systems, browsers and devices                                          |
| `pages.js`                | Every page, with the demo's ids                                                   |
| `scenarios.js`            | Every layer (dialog, sheet, menu) and flow, as steps                              |
| `audit.js`, `page.js`     | What is checked inside the page                                                   |
| `desktop.js`              | One desktop browser, current or old                                               |
| `mobile.js`               | One phone or tablet                                                               |
| `sweep.js`                | Every page at each width from 320 to 3840 pixels                                  |
| `server.js`               | Serves both builds with a fixed clock, and can slow, interrupt or cut the network |
| `stream.js`               | A recording made on the spot, so the player needs no Internet                     |
| `report.js`, `publish.js` | Collects the failures, writes the comment                                         |
| `record.js`               | Films the screen                                                                  |
| `visual.js`               | Compares a page's picture with the one from `main`                                |

Add a page to `pages.js` and a dialog or flow to `scenarios.js`. `npm test` fails when a page of the app is missing.

## Run it

Build both bundles in `web/web-app` first (`npm run build`, `npm run build:demo`), then, with Node 24:

```sh
npm ci
npm test
node desktop.js chrome             # or firefox, msedge, safari
node sweep.js firefox 0 4          # the first of four parts
ONLY='^page map' node desktop.js firefox
```

`ONLY` is a regular expression on scenario names. `HEADLESS=0` shows the browser. `RESULTS` names the folder for reports and screenshots; runs side by side each need their own.

`run.sh` is what the runners use. It changes settings and installs tools, so run it only on a disposable machine. Phones need `KIND=ios` with `VERSION` and `DEVICES` (a JSON array of simulator names), or `KIND=android` with `API`, `FAMILY` and `BROWSER`.

## What fails

- A page wider than its window, text cut off without an ellipsis, a control that something covers or that cannot be scrolled to, the end of a page left under the tab bar.
- A missing heading, a redirect, an uncaught exception.
- A critical or serious accessibility problem found by axe. Low contrast is listed in the report and does not fail: some of it is a choice of the design.
- A layer that Escape does not close, a flow that does not reach its end.

Every scenario runs, whatever failed before it.

A changed look fails nothing. Chrome, Firefox and Safari each picture every page at phone and desktop size, Safari at tablet and desktop size. Each run on `main` stores its pictures, and a pull request's comment lists the pages that differ from them.

## Phones

Presses are fingers, not scripted clicks. The suite paints three marks inside the real control, finds them in a screenshot of the whole device, browser bars and keyboard included, removes them and taps that spot. A bar over the control hides the marks. Dialogs are also tested with the keyboard open, while turning the device as someone types, and while the browser's bars fold behind them.

The test server adds a small script to the pages it serves, in memory, and talks to it over a local WebSocket with a fixed list of commands. Nothing of it reaches the builds or a deployment.

If the browser or its driver dies, the device starts again once, from the beginning. The comment says so. A failed check is never repeated. Crash logs are kept with the job's files.

## Limits

- Systems are the ones GitHub offers: Windows 11 and the two Windows Servers, three Ubuntu releases, macOS 15 and 26. There is no runner for Windows 10 or macOS 12 to 14.
- Phones and tablets are simulators and emulators. They do not show every behaviour of the hardware, and a foldable is a screen size, not a hinge.
- On macOS 15 hosts, the iOS simulator's stand-in for the GPU fails on the map's WebGL 2 uniform blocks and takes Safari's graphics process with it. There (iOS 15.5 to 18.5) the pages get no WebGL and the map shows the app's own fallback; on the newer hosts (iOS 26 and 27) the map draws, and the suite checks that it did, except on the iPad Pro, whose large canvas brings the same stand-in down there too. The map itself is only checked to have drawn: pins, gestures and its buttons are not exercised.
- The app offers no installation on phones, so only the desktop app window is tested.
- Older browsers: Chrome from 91, Firefox from 115 (the oldest the app is built for) and Edge from 120 (the oldest Microsoft keeps a driver for), a few releases apart. Safari's age follows the system, so desktop Safari is only that of macOS 15 and 26; the iOS simulators cover Safari from 15.5.
- Brave, Vivaldi and Opera run on Linux, as their makers ship them. Opera for Linux has no H.264 decoder (its users add one by hand), so its lessons and its app window, which Opera does not open, are skipped there. Chrome and Firefox on iOS, Opera and Brave on Android, and iPad split view are not covered.
- Samsung Internet runs on Android 11 phones and tablets: Samsung builds it for ARM alone, and Android 11 is the newest emulator here that translates ARM, and the oldest Android it supports. Samsung offers no download of its own, so `android.sh` takes the APK from APKMirror and refuses it unless its SHA-256 is the one pinned there; a new version means a new pin.
- The app draws no page narrower than 320 pixels. Where large system text leaves less, as in Firefox on Android, it shrinks the page to fit.
- Desktop zoom is tested as the window size it gives the page.
