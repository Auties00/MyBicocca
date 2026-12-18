# Web compatibility

Every invocation of Web App builds both static bundles and runs the same matrix. The verification job blocks preview and release on a failed or missing check. To require this for merging, select **Web compatibility gate** in branch protection. The workflow retains its existing web path filters and cancellation of superseded PR runs.

Run from web/compatibility with Node 24 after running npm ci, npm run build and npm run build:demo in web/web-app.

```sh
npm ci
npm test
npx playwright install chromium firefox webkit
node desktop.js chromium
node desktop.js webkit 0 4
```

The last two arguments select a zero-based shard and shard count. The four shards per engine cover all 3,521 integer widths from 320 to 3,840 CSS pixels with the PIN dialog open at 900px height. Each engine also tests a keyboard that shrinks and pans the visual viewport without resizing the page. Each engine leaves a page while its code is still loading and must not be brought back, and opens a PDF. Chromium repeats demo startup, e-learning navigation and the PDF with newer browser methods removed. Playwright checks the demo route catalogue in separate tabs at phone, tablet and desktop sizes and exercises search and bottom navigation. Chrome and Edge also reload the production login offline after service worker activation. In a separate temporary Chrome or Edge app window, the suite verifies standalone mode, rotates the PIN dialog and compares its appearance on return to portrait. The same-run comparison tolerates one pixel of rounding and minor antialiasing differences. The desktop suite also uses representative phone, tablet and desktop sizes and effective viewport sizes for desktop zoom. It runs axe on login and the PIN dialog, saves violations, and fails on critical issues. A missing heading, unexpected redirect, uncaught exception, horizontal page overflow or unreachable dialog action fails the scenario.

## Mobile

The matrix groups devices by runtime. On an isolated macOS runner use VERSION, DEVICES (a JSON array of simulator names) and KIND=ios. On an isolated Linux runner with KVM and the Android SDK use API, FAMILY, BROWSER (chrome or firefox) and KIND=android. Chrome runs on a Play Store image. Firefox runs on a separate Google APIs image and launches through an Android VIEW intent. Run bash run.sh. These scripts change emulator settings and install automation tools on the disposable runner.

Safari uses XCUITest. Android uses UiAutomator2 to start Chrome and adb for Firefox and native input. On mobile the loopback server adds a test-only script to HTML responses in memory. It connects to the same origin over a WebSocket and accepts a fixed set of commands for navigation, layout, focus and markers. This keeps DOM checks independent of Safari Web Inspector and GeckoDriver session startup. No probe is added to the build artifacts or deployments. The app runs on the runner's loopback interface and Android uses adb reverse. The production login and demo pages use separate origins. No credentials or live student records are needed.

Native swipes exercise the browser toolbar. A fixed viewport is logged when collapse cannot be confirmed. On iPhones the suite tries a second run with a layout selected through Settings. The requested positions are spread across models. A missing Settings control fails the scenario.

The PIN dialog test checks the visual viewport, samples hit targets, temporarily draws three markers inside the actual button and finds their locations in a full simulator or emulator screenshot. It removes the markers before tapping the physical screen coordinates. An empty submission must produce validation feedback and Cancel must close the dialog. Failure artifacts include the images and driver logs. If a browser bar covers the button, the markers disappear or the tap misses. Simulators do not reproduce all hardware behavior.

### When a browser dies

The runner asks the page for a drawn frame after a failed scenario. If the page no longer answers, or the driver could not start a session, the device runs again once from the beginning. The run carries a "Browser died" warning, and the first attempt is kept in a `-died` folder. A failed check never repeats, so a layout bug always fails the job, and so does a page that crashes the browser twice. On Android `processes.log` records what was killed and why. The Play Store is disabled on the emulator because it updates Chrome a few minutes after the first boot, closing it mid-test.

## Coverage boundaries

The authoritative targets are in matrix.js. Each mobile OS generation uses a representative patch. An unavailable runtime, browser or device fails its job. A foldable profile exercises narrow and wide display geometries. It does not emulate a hinge. Desktop systems are GitHub runner images, including Windows Server. Playwright Firefox and WebKit are engine builds. macOS Safari is driven separately by safaridriver.

No physical-device lab is used. Third-party iOS browser binaries, Samsung Internet, installed PWA shells, iPad multitasking, hardware cutouts and every possible browser preference are outside the verified matrix. The browser zoom scenarios reproduce viewport sizes only. Historical simulator availability depends on the runner host, Xcode and Apple's runtime catalogue.
