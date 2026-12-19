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
- The iOS simulator draws WebGL through a stand-in for Metal that aborts Safari's graphics process on GitHub's virtual Macs. On iPhones and iPads the pages are given no WebGL, so the map shows the app's own fallback; the map's drawing is tested by Safari, Chrome and Firefox on the computers.
- The app offers no installation on phones, so only the desktop app window is tested.
- Chrome and Firefox on iOS, Samsung Internet and iPad split view are not covered.
- Firefox 115 can only size its window, never narrower than 500 pixels: it is checked at tablet and desktop sizes. It is the extended release for old computers, and no phone runs it.
- The app draws no page narrower than 320 pixels. Where large system text leaves less, as in Firefox on Android, it shrinks the page to fit.
- Desktop zoom is tested as the window size it gives the page.
