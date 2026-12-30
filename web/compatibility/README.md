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

## What a run tests

Every pull request and every push to main that touches the web app runs the whole matrix: 278 targets in 482 jobs,
about 1,000 machine hours, 250 of them on Macs (measured in runs 51976516744 and 52150353281, the rest estimated).
A run may use every machine GitHub gives the account, less the few its own jobs need (`GIVEN` and `ITS_OWN`,
`src/config/githubRunners.ts`: raise the first as GitHub gives more); every other workflow waits meanwhile. With 50 Macs
and 90 other machines the Macs are through in about 6 and a half hours and all of it in 9 and a half to 11.

- **The first answers.** The devices of `src/config/first.ts` start before all the others, on machines kept for them: the
  current and the oldest browsers, the page widths, and the phones and tablets that found the most faults. The
  page widths answer a quarter of an hour after they start, one of every system within two hours, the last iPad and
  Android phone after about four.
- **Several runs.** All but the first devices wait, group by group, until those of the run before are through: up to 11
  hours for each run before it. A push to main waits in the same line, and with it its release; whoever releases can
  cancel a pull request's run by hand to go first. The first devices of every run ask for machines at once, up to 8 Macs and 10
  others a run, for the up to 4 hours they take; what GitHub has no Mac for runs in a later wave.
- **A new push** stops the run of its pull request before it. A run of main's is never stopped: the next push waits,
  and of several that wait only the newest runs.
- **Nothing is tested twice.** A target that an earlier run passed with the very same files of the web app
  (`src/config/webFiles.ts`) does not run again: a pull request merged or opened again, a push that changed only the
  Android app (`src/publish/earlier.ts`, runs of the last 12 days; the current and Beta desktop browsers, fetched when they run, only for a day). The commit a run tested and how its jobs ended are
  GitHub's own word. The page shows those devices with the run their results are from.
- **No machine.** GitHub cancels a job on a Mac that it finds none for, and any job after 24 hours in its queue.
  Nothing of the target ran then, so a later wave runs it (`src/cli/waves.ts`: one more for most targets, three for
  the Macs). A target no wave ran fails the gate as not run. A job whose machine never got ready runs again in the same
  way, and one that lost its device halfway, or ran out of time, leaves the checks it did not come to (`src/report/told.ts`).
- **Known reds** (`src/config/known.ts`): a scenario known to fail for a reason that is not the app's, with that reason and
  an end date at most two weeks away, does not fail a pull request; the page lists it as known. It never counts
  for a release: main tests such a target itself. So while an entry's fault is there, every push to main fails its gate, and
  a release needs an administrator (below).

A job passes the gate only when it succeeded and left its results.

## The pull request's page

Each pull request of this repository has one page of its checks, every workflow's, linked from the
bot's one comment (`web-compatibility/pr/<n>/` on R2; `src/publish/page`). `.github/workflows/pr-page.yml`
writes the link within a minute of the pull request being opened, reopened, taken out of draft or
pushed to; the page then follows the pull request's head and that commit's workflow runs and their
jobs from GitHub's public API while they go, at a pace that leaves a visitor's 60 requests an hour to
spare (every answer counts without a sign-in). It shows a section for each part of the pull request (`src/publish/page/checks.json`: the web
app, the Android app, the shared code, the landing page, the screenshots), the devices
within the web app's, with their problems, pictures and films, once the report job has written them.
Each workflow ends with a job that hands its results to the page (`.github/actions/pr-page`, name
`results`): each part's state, and the failed tests of its JUnit reports, grouped by cause. A new
part is an entry in checks.json and a line in its workflow's hand-in job; a test holds every job of
those workflows to a part, or to the list of those that never run on a pull request. The previews and
APKs are on the page as tiles, with their QR codes as soon as their links are handed in, and missing
screenshots as a notice. Nothing on it approves anything: the gate stands on the jobs alone.

## Releasing

A push to main is released once its gate passes, which needs every target passed for these very files, in this run or
in an earlier one. After the merge of a pull request whose run passed with the same files, that is about 20
minutes (the app's own checks and build), and longer by one target's time where it has a known red. Had main moved on
since that run, its files are others, and main tests every target.

A run that failed only for faults that are not the app's can still be released, by an administrator of the
repository, once it has finished: a short run on main names it and the targets whose failure is accepted.

```bash
gh workflow run web-app.yml --ref main -f release=<the run's id> -f accepted=<id>,<id>
```

Its job "Failures accepted for release" checks that the run, main's or a pull request's, tested main's files of the web app,
that its build, its report and its gate ran, that the gate failed for its targets only, and that every failing
target is named, those with a known red among them; the release then deploys the build that run tested. Until
then nothing else that touches the web app is merged: main would no longer have the files that were tested.

## Targets in two jobs

A job starts scenarios for 295 minutes, and what is left then is the next wave's; after the last wave it fails as "Not run". One of GitHub's slower
machines needs more than that for the whole suite on Android, where another takes 160. So every Android
target, Firefox on Windows for ARM and iOS run as two jobs, `<target-id>-part1` and `-part2` (iPhones on iOS 27, iPads on iPadOS 26 and 27.0 and
Chrome on Android 9 as three, iPads on 27.2 as four, iOS 15.4 and what only gets the "too old" notice as one), and each does every
second scenario, third or fourth (`src/config/parts.ts`). They are one target: counted once,
and passed only when every part has passed. With Chrome on Android 9 "fixture empty" runs as the very last
scenario of the last part: there the emulator's renderer crashes when its empty week page is photographed,
and a loss then costs that scenario alone.

## Running a target

```bash
npm ci
node src/cli/matrix.ts               # needs GITHUB_OUTPUT: writes the matrices; with GH_TOKEN, without what earlier runs passed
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
npm run typecheck      # every module, linted; the page's code against its oldest browsers; the structure
npm run structure      # the structure alone: what may import what, dead exports, unused dependencies
npm test               # unit tests, no browser
npm run test:browsers  # the page, site and desktop modules against local Edge and Firefox
npm run scenarios      # what every target registers, against src/suite/scenarios.json
```

The unit tests fail when a target loses a scenario of that list, or runs them in another order. After a scenario is
taken out or renamed on purpose, or one is added, `npm run scenarios -- --write` writes the list anew. What broke the
import rules when they were written is in `.dependency-cruiser-known-violations.json`, which only gets shorter.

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
