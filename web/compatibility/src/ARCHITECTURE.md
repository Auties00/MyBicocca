# The compatibility suite, rewritten

A from-scratch TypeScript rewrite of `web/compatibility`, built on maintained libraries. The old
suite (the `*.ts` files at the top of the folder, renamed from JavaScript) keeps running until every
target has moved over. Then it is deleted.

## Rules
- **Node 24 runs the code as written**, with its types stripped: erasable syntax only
  (`erasableSyntaxOnly`, `verbatimModuleSyntax`), `.ts` in local imports, no build step for Node code.
- **Page code is ordinary modules.** `src/page` is bundled by esbuild into IIFEs that target Chrome
  91, Firefox 115 and Safari 15. `eslint-plugin-es-x` limits the builtins it uses. Its tsconfig has
  no Node types. Nothing is ever sent as function source. Devices call `window.__ci.<name>(...)`
  through `Device.call`, typed by `PageApi`.
- **Contracts first.** These files are the only things modules share; change one only on purpose,
  and update every user:
  - `config/schema.ts`
  - `devices/device.ts`
  - `devices/native.ts` (its signatures)
  - `page/contract.ts`
  - `page/build.ts` (its signature)
  - `site/contract.ts`
  - `suite/context.ts`
- **Never fail fast, never repeat a check.** A browser that dies is restarted, and its scenario
  fails. Every other scenario still runs.
- **Prevent, don't dismiss.** Browser and OS popups are turned off before launch: policies, prefs,
  flags, simulator defaults, device owner. `Device.popups.answer` is the fallback. Each popup it
  answers is named once, in a warning at the end of the run.
- **Native input on phones.** Presses are proven by marker pixels found in a screenshot inside the
  predicted box (`viewportElementRect` on Android, calibration on iOS).
- **Prefer a maintained library to our own code.** Keep custom code only where the plan says why.

## Layout and libraries
- `config/`: zod schemas, plus pages, layers, flows and the matrix.
  - The matrix gives every target an `engine` (`legacy` | `ts`). It is typed and tested: unique
    ids, a runner allow-list, under 256 jobs, ordered by measured duration, max-parallel per OS.
- `page/`: in-page code.
  - Functions: `seek`, `target`, `paint`/`erase`, the layout audit (covered controls, overflow,
    split words), the layer state, the map, the service worker, video and camera.
  - `setup.ts` runs before the app: fixed clock, language, storage loss, no WebGL.
  - `build.ts` holds the esbuild bundling.
  - axe-core is injected as is.
- `site/`: the HTTP server for both builds.
  - It injects `__ciSetup`, the setup bundle and the page bundle.
  - It shapes the network (ok, slow, flaky, offline) and collects errors, requests and worker logs.
  - It also serves the university stand-in and the recorded stream.
  - On iOS it runs the probe: birpc over `ws`.
- `devices/`: one `Device` interface.
  - `desktop/`: WebdriverIO 10, BiDi where offered.
    - Old releases come from `@puppeteer/browsers` with a lockfile. Selenium images, pinned by
      digest, are used only where nothing else has a driver (Edge 104–119).
    - Each Safari session gets its own safaridriver.
    - Legacy adapters cover Firefox before 120 and Safari window sizing.
    - Policies and prefs are set per browser. Films use ffmpeg, with chapters.
  - `android/`: emulators started by a script that android-emulator-runner can call, with
    `appium-adb` 18.
    - Chrome, Samsung Internet and Edge run through chromedriver. Samsung uses browsertime's
      settings (`terrace`).
    - Firefox runs through geckodriver with `androidPackage`.
    - TestDPC policies, adb settings and `am set-debug-app`. Films come from Appium or
      screenrecord, per scenario.
  - `ios/`: `node-simctl` and the XCUITest session.
    - Page access goes through the probe, keeping Appium's `webviewConnectTimeout` in mind.
    - Simulator defaults turn the popups off. The Safari tab bar is set by plist. Films come from
      `simctl io recordVideo`.
  - `native.ts`: the marker search shared by Android and iOS.
- `suite/`: node:test test files, one per area: pages, layers, flows, dialogs, keyboard, rotation,
  bars, network, storage, installed app, English dark, sweep.
  - They run with isolation none from `cli/run.ts`.
  - Each test uses `scenario()` from `context.ts`.
- `report/`: a node:test reporter that writes a CTRF report per device (npm `ctrf`), plus
  screenshots, the page trace and film chapters, and a job summary through `@actions/core`.
- `publish/`: reads every job's CTRF.
  - It writes a small PR comment (headline, one table per platform, top problems with films, links
    to the job summary and an HTML report on R2).
  - It uploads through `@aws-sdk/client-s3` and `lib-storage`, with immutable keys per run.
  - The gate honours quarantine.
- `cli/run.ts`: `node src/cli/run.ts <target-id>`. It parses arguments with `node:util`
  `parseArgs`, provisions the target's devices one screen configuration after another, runs the
  suite and writes the reports.

## What each module replaces
- `config` replaces `matrix.ts`, `pages.ts`, `scenarios.ts` and `checks.test.ts` (its config tests).
- `page` replaces `page.ts`, `audit.ts`, `checks.ts`, `markers.ts`, and `server.ts`'s `setup`.
- `site` replaces `server.ts`, `bridge.ts`, `probe.ts`, `stream.ts` and `university.ts`.
- `devices/desktop` replaces `browser.ts`, `record.ts` (desktop) and parts of `desktop.ts`, plus
  `run.sh` (provisioning and policies).
- `devices/android` replaces `android.sh`, `device.ts` and the Android parts of `mobile.ts`.
- `devices/ios` replaces `apple.sh`, `safari.ts` and the iOS parts of `mobile.ts`.
- `suite` replaces the scenarios of `desktop.ts`, `mobile.ts` and `sweep.ts`, and `steps.ts`.
- `report` and `publish` replace `report.ts`, `publish.ts`, `visual.ts` and `gate.ts`.

## Migration
Each target has an `engine`. The workflow runs `run.sh` for `legacy` and `node src/cli/run.ts` for
`ts`. Targets move in batches: desktop, then Android, then iOS. A batch moves only when it gives the
same verdicts as the old suite on the same commit. When every target is `ts`, the old files go.
