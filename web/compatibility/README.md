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

## The small set and the full set

The whole matrix, the full set, takes two to three days with 20 jobs at once, 5 of them on Macs. A pull request and a
push to main therefore run the small set, about two hours (`src/config/selection.ts`), chosen by what
finds the app's faults:

- the current Chrome, Firefox, Edge and Safari, and the oldest Chrome and Firefox the app supports, each
  with every scenario;
- the page widths in Chrome and in Firefox, each sweep in one job (Safari's run in the full set);
- the current Android phone with Chrome and the current iPhone, with the scenarios that found the app's
  faults (`FAULT_SCENARIOS`: the layers, flows, turning, text spacing, page zoom and the pages a fault
  showed on);
- for two weeks each, the devices an app fault showed on in a full set (`JOINED`), with those scenarios
  or fewer. Past its date a device leaves the set by itself, and the run's log says so.

The report names a device's other scenarios as not chosen. The day the matrix chose the set on is the
one the report and the gate judge it by, though the run ends after a device's two weeks.

The full set runs only when a person starts it, before a release: on GitHub, Actions, "Full compatibility
test", "Run workflow", on the branch or tag chosen there, or

```bash
gh workflow run web-compatibility-full.yml --ref main -f release=true
```

Everyone with write access can start one, and run a finished one again. `release` ticked, main is released
once everything passes; not ticked, nothing follows. No push, pull request or schedule starts it
(`.github/workflows/web-compatibility-full.yml` has no other trigger), and web-app.yml's first job refuses a full set
that a bot started or that another workflow asks for. It runs web-app.yml's own jobs, waits in a queue of its own and has a check of its own, "Web
compatibility gate (full set)". It writes no bot's comment and moves no pull request's page: that is the
small set's. Its results are in its run's summary.

The full set takes all but two of the machines the plan gives at once (`SLOTS`, `src/config/githubRunners.ts`): a
small set started meanwhile takes longer.

## The pull request's page

Each pull request of this repository has one page of its checks, every workflow's, linked from the
bot's one comment (`web-compatibility/pr/<n>/` on R2; `src/publish/page`). `.github/workflows/pr-page.yml`
writes the link within a minute of the pull request being opened, reopened, taken out of draft or
pushed to; the page then follows the pull request's head and that commit's workflow runs and their
jobs from GitHub's public API while they go, at a pace that leaves a visitor's 60 requests an hour to
spare (every answer counts without a sign-in). It shows a section for each part of the pull request (`src/publish/page/checks.json`: the web
app, the Android app, the shared code, the landing page, the screenshots), the small set's devices
within the web app's, with their problems, pictures and films, once the report job has written them.
Each workflow ends with a job that hands its results to the page (`.github/actions/pr-page`, name
`results`): each part's state, and the failed tests of its JUnit reports, grouped by cause. A new
part is an entry in checks.json and a line in its workflow's hand-in job; a test holds every job of
those workflows to a part, or to the list of those that never run on a pull request. The previews and
APKs are on the page as tiles, with their QR codes as soon as their links are handed in, and missing
screenshots as a notice. Nothing on it approves anything: the gate stands on the jobs alone.

## Releasing

A push to main releases only when a full set passed for that commit, or for one with the same tree (a
pull request's head merged unchanged). Without one the push's run ends with the notice "not released:
no full set has passed for this commit", not red. A full set started on main with `release` ticked
releases its commit once its gate passes. While a full set runs, nothing is merged into main: a release with
failures named (below) needs main to still have the code the full set tested, and a merge meanwhile
leaves it nothing to release.

A full set whose gate failed only for known faults that are not the app's can still be released, by an
administrator of the repository, once it has finished: a short run on main names it and the targets whose
failure is accepted.

```bash
gh workflow run web-app.yml --ref main -f release=<the full set's run id> -f accepted=<id>,<id>
```

Its job "Full set accepted for release" checks that the run is a full set for this commit or its tree,
that its build, its report and its gate ran, that the gate failed for its targets only, and that every
failing target is named; the release then deploys the build that full set tested.

## Targets in two jobs

A job starts scenarios for 295 minutes, and what is left then fails as "Not run". One of GitHub's slower
machines needs more than that for the whole suite on Android, where another takes 160. So every Android
target, Firefox on Windows for ARM and iOS run as two jobs, `<target-id>-part1` and `-part2` (iOS 27 and
Chrome on Android 9 as three, iOS 15.4 and what only gets the "too old" notice as one), and each does every
second scenario, or every third (`src/config/parts.ts`). They are one target: in the same set, counted once,
and passed only when every part has passed. With Chrome on Android 9 "fixture empty" runs as the very last
scenario of the last part: there the emulator's renderer crashes when its empty week page is photographed,
and a loss then costs that scenario alone.

## Running a target

```bash
npm ci
node src/cli/matrix.ts               # needs GITHUB_OUTPUT: writes the matrix per system (MYBICOCCA_SELECTION=small: the small set)
node src/cli/run.ts <target-id>      # one target, as CI runs it (desktop targets run locally as is)
node src/cli/run.ts <target-id>-part2   # one of its jobs, where it runs in parts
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
