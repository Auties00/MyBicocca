# Web compatibility

Every page, layer and flow of the web app, on every browser and device the app supports: desktop
browsers (current, Beta, older releases picked by rule, Brave, Vivaldi, Opera), Android emulators
(Chrome, Firefox, Samsung Internet, Edge, Opera, Custom Tabs, WebView) and iOS simulators (Safari,
Firefox, SFSafariViewController, WKWebView), at the screen configurations the matrix spreads over them.

## Running a target

```bash
npm ci
node src/cli/matrix.ts               # needs GITHUB_OUTPUT: writes the matrix per system
node src/cli/run.ts <target-id>      # one target, as CI runs it (desktop targets run locally as is)
MYBICOCCA_ONLY='^page ' node src/cli/run.ts <target-id>   # only the scenarios whose name matches
```

The builds come from `web/apps/consumer` (`npm run build`, and for the demo
`VITE_DEMO_STREAM=/__ci/stream npm run build:demo`); point the suite at them with
`MYBICOCCA_PROD_BUILD` and `MYBICOCCA_DEMO_BUILD` when they are elsewhere. Android targets take
`--boot` to start an emulator locally; iOS targets need a Mac with Xcode.

## Checks

```bash
npm run typecheck      # every module, linted; the page's code against its oldest browsers
npm test               # unit tests, no browser
npm run test:browsers  # the page, site and desktop modules against local Edge and Firefox
```

## Updating Android browsers

Chrome, the WebView, Edge and Samsung Internet are pinned from Google Play, which refuses GitHub's
runners: the Android jobs download them from the R2 mirror instead. From your PC (with the Android
SDK, for aapt2, and `gh` logged in):

```bash
node src/cli/mirror.ts update --dry-run   # what Google Play publishes, against the pins and the mirror
node src/cli/mirror.ts update             # newer releases downloaded, stored on the mirror, pinned
```

then commit `src/devices/android/pins.ts` (and `src/config/pins.ts` when Samsung's major moved).
The files reach R2 straight with the `R2_*` variables set, or else through a draft release and the
`web-compatibility-apk-mirror.yml` workflow, which GitHub runs only once it is on the default branch.
