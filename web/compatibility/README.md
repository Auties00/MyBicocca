# Web compatibility

Every page, layer and flow of the web app, on every browser and device the app supports: desktop
browsers (current, Beta, older releases picked by rule, Brave, Vivaldi, Opera), Android emulators
(Chrome, Firefox, Samsung Internet, Edge, Opera, Custom Tabs, WebView) and iOS simulators (Safari,
Firefox, SFSafariViewController, WKWebView), at the screen configurations the matrix spreads over them.

How it is built, and the rules every part follows: [src/ARCHITECTURE.md](src/ARCHITECTURE.md).

## Running a target

```bash
npm ci
node src/config/matrix.ts            # needs GITHUB_OUTPUT: writes the matrix per system
node src/cli/run.ts <target-id>      # one target, as CI runs it (desktop targets run locally as is)
MYBICOCCA_ONLY='^page ' node src/cli/run.ts <target-id>   # only the scenarios whose name matches
```

The builds come from `web/apps/consumer` (`npm run build`, and for the demo
`VITE_DEMO_STREAM=/__ci/stream npm run build:demo`); point the suite at them with
`MYBICOCCA_PROD_BUILD` and `MYBICOCCA_DEMO_BUILD` when they are elsewhere. Android targets take
`--boot` to start an emulator locally; iOS targets need a Mac with Xcode.

## Checks

```bash
npm run typecheck      # every module, the page's code against its oldest browsers
npm test               # unit tests, no browser
npm run test:browsers  # the page, site and desktop modules against local Edge and Firefox
```
