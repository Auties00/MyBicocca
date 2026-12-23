# Web compatibility

Every page, layer and flow of the web app, on every browser and device the app supports: desktop
browsers (current, Beta, older releases picked by rule, Brave, Vivaldi, Opera), Android emulators
(Chrome, Firefox, Opera, Custom Tabs, WebView) and iOS simulators (Safari, Firefox,
SFSafariViewController, WKWebView), at the screen configurations the matrix spreads over them.
Samsung Internet and Edge for Android are not tested: both are published for ARM only, and no
emulator here runs them. Google Play and the Galaxy Store offer no x86 build of Samsung Internet, and
the API 30 image's ARM translation stops it with an illegal instruction. Edge 159 dies the same way
there, finds no ARM translation on the API 31 to 33 images, crashes on API 34 and cannot load its
renderer on API 37; GitHub's arm64 runners have no KVM, and Google ships no Linux arm64 emulator
(config/android.ts).

iOS 16.4 is not tested either: Xcode 26.6, the only Xcode on the macos-26 runners, launches
WebDriverAgent's test runner suspended on the 16.4 runtime and never resumes it ("The test runner
hung before establishing connection", every 16.4 job of run 50965071702), and Appium's way around
xcodebuild (`usePreinstalledWDA`) needs iOS 17 or later. To be tried again with a newer Xcode; the
reason is kept with the iOS releases in `src/config/ios.ts` (`IOS_LEFT_OUT`).

The map is not drawn on iOS: no iOS simulator gets WebGL, so the map pages there show, and are
checked as, what the app shows a browser without WebGL. A pass on an iOS map page says nothing of the
map's drawing, and every iOS configuration's description in the report ends "map not drawn (no WebGL
on the simulator)". The simulator's stand-in for the GPU aborts on the map's WebGL whatever the iOS
version (every map page of iOS 18.6 and 26.5 in run 51154186076, as of 15.5 and 17.5 before), and
the page never answers after it (`src/config/ios.ts`, `IOS_DRAWS_MAP`). Android emulators and
desktop browsers draw the map.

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

Chrome and the WebView are pinned from Google Play, which refuses GitHub's runners: the Android jobs
download them from the R2 mirror instead. From your PC (with the Android SDK, for aapt2,
and `gh` logged in):

```bash
node src/cli/mirror.ts update --dry-run   # what Google Play publishes, against the pins and the mirror
node src/cli/mirror.ts update             # newer releases downloaded, stored on the mirror, pinned
```

then commit `src/devices/android/pins.ts`.
The files reach R2 straight with the `R2_*` variables set, or else through a draft release and the
`web-compatibility-apk-mirror.yml` workflow, which GitHub runs only once it is on the default branch.
