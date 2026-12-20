# The compatibility suite, rewritten

This folder is a from-scratch TypeScript rewrite of `web/compatibility` on maintained libraries.

The agreed plans are the source of truth: the final plan, and the architecture plan. Every module is
reviewed against them by adversarial agents before it counts as done. Anything that departs from
them is asked about first.

The old suite is the `*.ts` files at the top of the folder, renamed from JavaScript. It keeps
running until every target has moved over, and then it is deleted.

## Rules
- **Node 24 runs the code as written**, with its types stripped. Only erasable syntax is allowed
  (`erasableSyntaxOnly`, `verbatimModuleSyntax`), local imports use `.ts`, and Node code has no
  build step.
  - tsx is not used: it inserts `__name()`, which breaks code that runs in the page.
  - The tsconfigs do not extend the web app's base, which resolves modules the way a bundler does.
    Node needs `nodenext` here.
- **Page code is ordinary modules.**
  - esbuild bundles `src/page` into IIFEs for Chrome 91, Firefox 115 and Safari 15.5.
  - `eslint-plugin-es-x` limits the builtins to those targets.
  - Its tsconfig (`src/page/tsconfig.json`) has no Node types.
  - Nothing is ever sent as function source. Devices call `window.__ci.<name>(...)` through
    `Device.call`.
- **Contracts first.** These are the only things modules share. Change one only on purpose, and
  update every user in the same change:
  - `config/schema.ts`
  - `devices/device.ts`
  - `devices/native.ts` (its signatures)
  - `page/contract.ts`
  - `page/index.ts` (its `api` and `PageApi` exports)
  - `page/build.ts` (its signature)
  - `site/contract.ts`
  - `suite/context.ts`
  - `report/contract.ts`
- **Never fail fast, never run a check twice.**
  - When the browser dies, its scenario fails. The device restarts it, rebooting the emulator or
    simulator if needed, and the suite goes on with the next scenario.
  - After `MAX_RESTARTS`, the remaining scenarios are skipped with that reason.
  - The restart is our code in `scenario()`; node:test never retries anything.
- **Prevent, don't dismiss.** Browser and OS popups are turned off before launch: policies, prefs,
  flags, simulator defaults, and the device owner (TestDPC, already pinned by hash in `android.sh`).
  - `Device.popups.answer` is the fallback. Each popup it answers is named once, in a warning at the
    end of the run.
  - One check fails if any browser window other than the page's is found (`popups.windows`).
  - Each run checks once that the policies took effect (`chrome://policy`), and that the browser
    reads its flags (`chrome://version`, after `am set-debug-app`).
- **Native input on phones.** A press counts as proven when its marker pixels are found in a
  screenshot. The search looks first inside the predicted box (`mobile: viewportElementRect` on
  Android, calibration on iOS), and the markers decide where to tap.
- **A maintained library wherever one exists.** Code stays custom only where the plan gives the
  reason: the layout audit, the server's injections, ffmpeg films with chapters, and axe injected
  directly.

## Layout and libraries
- `config/`
  - zod schemas, pages, layers and flows.
  - `support.ts` picks old releases by rule from one support file shared with Vite: the lowest
    supported, every frozen last release, and the fewest versions that cover 95% of Italian traffic.
  - `matrix.ts`: each target has an `engine` and, for phones, its `screens`, spread so that every
    bar position, text size, theme and posture gets the full suite somewhere.
    - Typed and tested: unique ids, a runner allow-list, under 256 jobs, ordered by last measured
      duration, and split per OS with its own max-parallel.
- `page/`: in-page code.
  - `seek`, `target`, `paint` and `erase`.
  - The layout audit: covered controls, overflow, split words, and controls under the browser's
    bars.
  - The layer and focus state: the focus moves into a layer, Tab stays inside, it returns to the
    opener, and the focus ring is visible.
  - Error and empty states (an ErrorState or `role=alert` on a demo page fails the scenario).
  - The map, the service worker, video, camera and paint failures (fonts, images).
  - Layout shift through `web-vitals`.
  - axe-core: WCAG 2.2, target size, and dark-mode contrast checked against a stored list. It is
    loaded from `/__ci/axe.js` only when asked for.
  - `setup.ts` runs before the app: fixed clock, language, storage loss or blocking, no WebGL.
  - `build.ts` holds the esbuild bundling.
- `site/`: on hono (`@hono/node-server`), both builds.
  - It injects `__ciSetup`, the setup bundle and the page bundle into every document, including the
    suite's own pages.
  - It shapes the network (ok, slow, flaky, offline) and serves fixtures (normal, empty, huge, long
    names).
  - It collects errors, requests and the service worker's messages, and can redeploy for the
    update check.
  - It also serves the university stand-in and the recorded stream.
  - The probe runs over birpc and `ws`.
- `devices/`
  - `desktop/`: WebdriverIO 10, BiDi where offered, and CDP for old Chrome.
    - Old releases come from `@puppeteer/browsers` with a lockfile. Selenium images pinned by digest
      only where nothing else has a driver (Edge 104–119).
    - Each Safari session gets its own safaridriver.
    - Adapters cover Firefox before 120 (frame script, `devPixelsPerPx`) and Safari's window
      sizing.
    - Policies and prefs per browser, per system: Windows at 125% and 150% scaling, default and
      minimum font sizes.
    - Films use ffmpeg with chapters.
  - `android/`: emulators start through one script that `reactivecircus/android-emulator-runner`
    calls, with cached system images and identical cold boots. `appium-adb` 18 handles readiness,
    rotation, ports and typing.
    - Foldables use real hinge profiles with `adb emu fold`.
    - Chrome, Samsung Internet (with browsertime's settings: `terrace`), Edge and Opera run through
      chromedriver.
    - Firefox runs through geckodriver with `androidPackage`, but only after a prototype proves it
      on 115 and 122. Use geckodriver 0.35 below Firefox 128 and 0.37 from it on.
    - Until then Samsung and Firefox keep the probe. Once they are proven, the probe goes.
    - The in-app test apps: Custom Tabs, and a pinned WebView.
    - TestDPC policies, adb settings and `am set-debug-app`.
    - Films come from Appium's recorder, per scenario.
  - `ios/`: `node-simctl` and the XCUITest session.
    - Pages are driven through Appium's Safari web context, with a long `webviewConnectTimeout`.
      The probe is not used on iOS. This is the plan's rule ("if cold starts are reliable, iOS moves
      to standard WebDriver"), backed by the experiments:
      - cold starts worked 3 times out of 3 on iOS 15.5 (30–50 s) and on 27.2 (99–369 s), with a
        long timeout;
      - 20 minutes of soaks saw no inspector disconnects.
    - Simulator defaults turn the popups off (WebUI AutoFillPasswords; the keyboard's
      introduction). The camera is denied in PerSitePreferences.db, and location through
      `simctl privacy`.
    - The Safari tab bar is set with `PreferredCapsuleLayoutStyle`, followed by a relaunch.
    - Firefox for iOS is built on the runner. The in-app test apps: SFSafariViewController and
      WKWebView.
    - Home Screen web apps on iOS 26 and later.
    - Films come from `simctl io recordVideo`.
  - `native.ts`: the marker search shared by Android and iOS.
- `suite/`: node:test files, one per area, each scenario through `scenario()`. A job has one iOS
  simulator with one screen configuration, or one Android emulator with up to three, each
  configuration in its own process. The areas:
  - `start` (the browser starts);
  - pages and layers at every configuration, with the bars folded natively before each audit;
  - flows, with back, forward and reload;
  - dialogs at every usual size and zoom;
  - keyboard and focus, and the keyboard covering part of the page;
  - turning the device (and turning while typing), and swiping behind a dialog;
  - bar positions;
  - text and zoom, each asserting that the setting changed the page;
  - windows: Split View, Slide Over, Stage Manager, Android split screen, freeform, desktop
    windowing, and heights from 300 to 600;
  - desktop site mode, and requesting the mobile site on iPad;
  - reduced motion, hover and pointer, forced colours, and the half-open foldable posture;
  - network (slow, interrupted, offline, leaving a page while it loads);
  - storage lost or blocked; the service worker update; offline after a warm visit;
  - time zones and DST: 23:50 and 00:10 in Rome, 29 March and 25 October, New York, Tokyo;
  - error and empty states and fixtures;
  - axe; layout shift; paint failures; visual diffs against main's approved baselines (a gate);
  - CPU throttling, and Lighthouse on 5 routes (the `lighthouse` package, added by the suite
    module);
  - print, PDF, the installed app window or Home Screen web app, and the width sweep;
  - English UI on all pages, and English dark;
  - warm visits;
  - hover-only controls on touch;
  - a translation stand-in (the page's text rewritten as a translator would);
  - on iOS before 15.5, a readable "unsupported" page.
- `report/`: a node:test reporter.
  - It writes a CTRF report per configuration with npm `ctrf`, plus screenshots, the page trace
    and film chapters.
  - It writes the job summary, groups, annotations and outputs through `@actions/core`.
  - It sorts failures by kind (product, infrastructure, unknown).
- `publish/`
  - It reads every job's CTRF, and the old engine's `report.json` through `legacy.ts` while both
    engines run. `parity.ts` compares a hand-started run's verdicts with the normal run's (see Migration).
  - The PR comment is small: a headline, one table per platform (one row per job when the devices
    don't fit), the top problems with films, and links to the job summary and an HTML report on R2.
    It is posted with `marocchino/sticky-pull-request-comment`, pinned by SHA.
  - Job summaries come from `ctrf-io/github-test-reporter`.
  - Uploads use `@aws-sdk/client-s3` and `lib-storage`, with immutable keys per run and an R2
    lifecycle on these folders only.
    - Visual baselines are kept per main commit and compared with `@wdio/image-comparison-core`;
      `pixelmatch` checks that a page is restored after turning.
    - A per-check history gives each check's flake rate and duration.
  - The gate honours quarantine and report-only targets. Fork PRs get a summary only.
- `cli/`
  - `run.ts <target-id>` (`node:util` `parseArgs`, zod for the environment) provisions the machine
    and runs `screen.ts` once per screen configuration, each in its own process.
  - The same command reproduces any target locally. CI-only steps (the emulator runner, policies)
    are scripts it calls.
- CI around it:
  - the comment and films come only from runs that were not cancelled (done in Phase 0);
  - caches for Appium, WDA, AVD system images and browsers;
  - artifacts kept 14 days;
  - the report only for the PR's head;
  - a weekly job that opens a PR with new pins and hashes, plus a check of every pinned URL and
    hash.

## What each module replaces
- `config` replaces `matrix.ts`, `pages.ts`, `scenarios.ts` and the config tests in
  `checks.test.ts`.
- `page` replaces `page.ts`, `audit.ts`, `checks.ts`, `markers.ts`, and `server.ts`'s `setup`.
- `site` replaces `server.ts`, `bridge.ts`, `probe.ts`, `stream.ts` and `university.ts`.
- `devices/desktop` replaces `browser.ts`, the desktop half of `record.ts`, the desktop parts of
  `desktop.ts`, and the provisioning and policies in `run.sh`.
- `devices/android` replaces `android.sh`, `device.ts` and the Android parts of `mobile.ts`.
- `devices/ios` replaces `apple.sh`, `safari.ts` and the iOS parts of `mobile.ts`.
- `suite` replaces the scenarios in `desktop.ts`, `mobile.ts` and `sweep.ts`, and `steps.ts`.
- `report` and `publish` replace `report.ts`, `publish.ts`, `visual.ts` and `gate.ts`.

## Migration
- Each target has an `engine`, `legacy` or `ts`. The workflow runs `run.sh` for `legacy` and
  `node src/cli/run.ts` for `ts`.
- To move a batch, the workflow is started by hand on the same commit, with that batch switched to
  `ts` (input `ts`, a list of target ids or kinds). `publish/parity.ts` compares that run's verdicts
  with the normal run's.
- The batch moves only when the verdicts match, or when every difference is explained (a check the
  old suite lacked, or a known bug of the old suite).
- Desktop goes first: it can be checked locally, and every later batch reuses its suite. Android and
  iOS follow.
- When every target is `ts`, the old files go, and with them `publish/legacy.ts` and `sirv`.
