// How a browser is started at an address and its page reached: by Appium's chromedriver, by a driver of its own on a socket
// Appium does not list, by geckodriver, by the in-page probe, or by nothing but the screen.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { remote } from 'webdriverio';
import { IMAGE_CHROME } from '../../../config/android.ts';
import { madeUpCamera } from '../../../config/camera.ts';
import type { Site } from '../../../site/contract.ts';
import { DeviceDied, type DeviceInfo } from '../../device.ts';
import { geckodriverFor } from '../../../config/geckodriver.ts';
import type { Emulator } from '../adb.ts';
import { FIREFOX_EXTRAS, TEST_APP, type BrowserApp } from '../browsers.ts';
import { appiumListsSocket, chromedriverCapabilities, chromiumMilestone, geckoCapabilities, pickContext, socketFrom } from '../capabilities.ts';
import { lockedChromedriver, pinnedChromedriver, startChromedriver, startGeckodriver } from '../drivers.ts';
import type { AndroidSetup, Common, Notes } from '../parts.ts';
import { chromedriverPinFor, pinnedGeckodriver } from '../pins.ts';
import { firefoxOnGpu } from '../drawing.ts';
import { isDead, ProbeChannel, WebDriverChannel } from '../page.ts';
import { middle, notResponding, welcomeStep, resumedPackage, bringForward, repeatedDialog, type Answer, type UiNode } from '../ui.ts';
import { firstLine, messageOf } from '../../../errors.ts';
import type { Evidence } from '../evidence.ts';
import type { Tabs } from '../page/tabs.ts';
import type { Dialogs } from '../screen/dialogs.ts';
import type { Windows } from '../screen/windows.ts';
import type { Stance } from '../screen/stance.ts';
import type { Driver } from './reached.ts';
import type { Sessions } from './sessions.ts';

/** The guest's 1-minute load average below which a browser is started (`start`): settled enough to answer. */
const GUEST_SETTLED = 8;

/** What it asks of the device. */
interface StartNeeds {
	readonly sessions: Sessions;
	readonly evidence: Evidence;
	readonly tabs: Pick<Tabs, 'adoptWindows' | 'claims' | 'focusTab'>;
	readonly dialogs: Pick<Dialogs, 'answer'>;
	readonly stance: Pick<Stance, 'foldAsConfigured'>;
	readonly windows: Pick<Windows, 'free'>;
	pkg(): string;
	running(): Promise<boolean>;
	sleep(ms: number): Promise<void>;
}

/** Starts one browser, first or again. */
export class Start {
	readonly #setup: AndroidSetup;
	readonly #e: Emulator;
	readonly #app?: BrowserApp;
	readonly info: DeviceInfo;
	readonly #notes: Notes;
	readonly #d: StartNeeds;
	/** Whether the browser was started before. */
	#startedOnce = false;
	/** Whether Firefox was started again since its settings were visited: its bar does not fold then (browserUi.ts `throughSettings`). */
	barFixed = false;
	/** How often that visit failed since the start. */
	barVisits = 0;

	constructor(common: Common, device: StartNeeds) {
		this.#setup = common.setup;
		this.#e = common.e;
		this.#app = common.app;
		this.info = common.info;
		this.#notes = common.notes;
		this.#d = device;
	}

	/** The intent that shows an address (`#shows`), in a window of its own size when screen/windows.ts `free` says so. */
	intent(url: string, fresh: boolean): string[] {
		const [am, start, ...rest] = this.#shows(url, fresh);
		return this.#d.windows.free ? [am!, start!, '--windowingMode', '5', ...rest] : [am!, start!, ...rest];
	}

	/** In the browser, the Custom Tab, or the WebView. */
	#shows(url: string, fresh: boolean): string[] {
		const target = this.#setup.target;
		if (target.browser === 'webview') return ['am', 'start', '-W', ...(fresh ? ['-S'] : []), '-n', TEST_APP.webview, '-d', url];
		if (target.browser === 'customtabs')
			return ['am', 'start', '-W', '--activity-clear-task', '-n', TEST_APP.customTabs, '-d', url, '--es', 'host', this.#app!.package];
		const app = this.#app!;
		const start = ['am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', url];
		if (app.engine === 'gecko') return [...start, ...FIREFOX_EXTRAS, '-p', app.package];
		// Chromium reuses the tab an app id opened, instead of a new tab per address.
		const reuse = ['--es', 'com.android.browser.application_id', app.package];
		return app.name === 'opera' ? [...start, ...reuse, '-p', app.package] : [...start, ...reuse, '-n', `${app.package}/${app.activity}`];
	}

	/**
	 * Firefox started again restores the tabs it had, and opens the address in a new tab beside them:
	 * each restart and reopen added one (13 tabs on the API 28 emulator after one run, CI run
	 * 51100995406's android-34 restarts too), and the tabs restored behind the page are ones the probe
	 * cannot see (a tab in the background drops its socket). Its saved tabs (android-components'
	 * session file in its data, which only root can reach: the Google APIs images Firefox runs on give
	 * it) are deleted while it is stopped, so it starts with the address's tab alone, as a first start
	 * does. Its profile (storage, service workers, settings) stays.
	 */
	async #forgetTabs(): Promise<void> {
		if (this.#app?.engine !== 'gecko') return;
		const file = `/data/data/${this.#app.package}/files/mozilla_components_session_storage_gecko.json`;
		await this.#e.sh(['am', 'force-stop', this.#app.package]);
		const answer = await this.#e.sh(['su', '0', 'rm', '-f', file]).catch((error: unknown) => {
			if (isDead(error)) throw error;
			return messageOf(error);
		});
		if (answer.trim()) console.warn(`Firefox's saved tabs were not deleted, so it restores them beside the page: ${answer.trim()}`);
	}

	/**
	 * Starts the browser at an address and connects the page channel to it. `fold`: first folded as the
	 * screen configuration says, once the guest answers and has settled (`fold` gives up after 15 s), at
	 * the first start and after a reboot only, never under a scenario's posture.
	 */
	async start(url: string, fold = false): Promise<void> {
		this.barFixed = this.#startedOnce;
		this.#startedOnce = true;
		this.barVisits = 0;
		const { driving, site } = this.#setup;
		// A browser started (first, again, reopened) has made no swipe yet: every swipe, the device's own
		// on the bars or an offer included, goes through the emulator's count (firstSwipe.ts).
		this.#e.swipes = 0;
		await this.#forgetTabs();
		this.#notes.startNotes = [];
		// The home screen drawn first (`am start -W` returns once it is): a launcher still starting when
		// the browser is opened came to the front over it (CI run 51320866412, three Firefox jobs). Only
		// with the browser not running (every caller stops it first), never under a scenario's page.
		if (!(await this.#d.running())) {
			// The activity manager answering first: just past `sys.boot_completed` an API 34 emulator under
			// load still said "Can't find service: activity", and nothing it was asked then held.
			let ready = false;
			for (let end = Date.now() + 60_000; !ready && Date.now() < end; ) {
				ready = !/can't find service/i.test(await this.#e.sh(['dumpsys', 'activity', 'activities'], 30_000).catch((error: unknown) => messageOf(error)));
				if (!ready) await this.#d.sleep(2000);
			}
			if (!ready) this.#notes.startNotes.push('The activity manager did not answer within 60 s of the start: the browser was started anyway');
			// The guest settled: at a load average of 25 after a boot beside other work, Firefox reached its
			// page but the probe did not answer from it within 90 s. Waited for, bounded, and said.
			const load = async () => Number.parseFloat((await this.#e.sh(['cat', '/proc/loadavg'], 15_000).catch(() => '0')).split(' ')[0]) || 0;
			let busy = await load();
			for (let end = Date.now() + 180_000; busy >= GUEST_SETTLED && Date.now() < end; busy = await load()) await this.#d.sleep(5000);
			if (busy >= GUEST_SETTLED) this.#notes.startNotes.push(`The emulator stayed busy (load average ${busy}) for 3 minutes before the start: the browser was started anyway`);
			await this.#e.sh(['am', 'start', '-W', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.HOME'], 60_000).catch((error: unknown) => {
				if (isDead(error)) throw error;
				this.#notes.startNotes.push(`The home screen was not drawn within 60 s (${firstLine(error)}): the browser was started anyway`);
			});
		}
		// After the waits above where the browser was not running: the guest answers and has settled.
		if (fold) await this.#d.stance.foldAsConfigured();
		if (driving === 'geckodriver') {
			// geckodriver starts Firefox itself, with the prefs in its config file.
			const major = Number.parseInt(this.info.browserVersion, 10);
			const version = geckodriverFor(major);
			if (!pinnedGeckodriver(version)) throw Error(`geckodriver ${version} is not pinned for Android (pins.ts GECKODRIVER)`);
			const server = await startGeckodriver(version, this.#setup.cache);
			let driver: Driver;
			try {
				const browser = await remote({
					hostname: '127.0.0.1',
					port: server.port,
					path: '/',
					capabilities: geckoCapabilities({
						serial: this.#setup.emulator.serial,
						package: this.#d.pkg(),
						major,
						camera: madeUpCamera(this.#setup.target),
						onGpu: firefoxOnGpu(this.#setup.target)
					}) as WebdriverIO.Capabilities,
					connectionRetryCount: 0,
					connectionRetryTimeout: 300_000,
					logLevel: 'warn'
				});
				driver = { browser, server, name: 'geckodriver' };
			} catch (error) {
				await server[Symbol.asyncDispose]();
				throw new DeviceDied(`geckodriver could not start Firefox: ${messageOf(error)}`, { cause: error });
			}
			await this.#d.sessions.newSession().catch(async (error: unknown) => {
				await this.#d.sessions.endDriver(driver);
				throw error;
			});
			const channel = new WebDriverChannel(this.#d.sessions.web);
			this.#d.sessions.reached = { by: 'webdriver', channel, tabs: {}, driver };
			await this.#d.sessions.web((b) => b.url(url));
			await channel.ready();
			await this.#d.tabs.adoptWindows();
			return;
		}
		if (driving === 'native') {
			// A browser the app turns away (the API 28 image's Chrome 69): started, and only its screen read.
			const declared = IMAGE_CHROME[this.#setup.target.api];
			if (this.info.browserVersion !== declared)
				throw new DeviceDied(
					`The image's Chrome is ${this.info.browserVersion}, not the ${declared} config/android.ts IMAGE_CHROME declares for API ${this.#setup.target.api}`
				);
			// The session first, and the screen's tree read once, then the browser: Chrome 69 gives its page to the
			// accessibility tree for certain only if UiAutomation was connected when it started. Started before it, every page
			// of that start stayed out of the tree, though the screen showed it (CI run 51907077991: all ten openings
			// of the first start, the twenty of two later starts there within 3 s).
			await this.#d.sessions.newSession();
			// One reading that works is what connects it: a cold server's first may fail, and is waited through,
			// 30 s at most; a browser or emulator that died ends the start.
			let read: string | undefined = 'not tried';
			for (const end = Date.now() + 30_000; read !== undefined && Date.now() < end; ) {
				read = await this.#d.sessions.tree().then(
					() => undefined,
					(error: unknown) => {
						if (isDead(error)) throw error;
						return messageOf(error);
					}
				);
				if (read !== undefined) await this.#d.sleep(1000);
			}
			if (read) this.#notes.startNotes.push(`The screen's tree could not be read before Chrome started (${read}): started anyway`);
			await this.#e.sh(this.intent(url, true), 120_000);
			return;
		}
		if (driving === 'probe') {
			if (!site.probe) throw Error('The probe was not served: start the site with `probe: true` for this browser');
			const generation = site.probe.generation;
			await this.#e.sh(this.intent(url, true), 120_000);
			await this.#d.sessions.newSession();
			this.#d.tabs.claims.keepOnly(undefined);
			const channel = new ProbeChannel(site.probe, () => this.#d.running(), this.#d.tabs.claims);
			this.#d.sessions.reached = { by: 'probe', channel };
			await this.#firstDocument(site.probe, generation, url);
			// This device's own document: the newest, which the start just loaded.
			if (!channel.resolve()) throw new DeviceDied(`${this.info.browser}'s page is not connected to the probe`);
			return;
		}
		await this.#e.sh(this.intent(url, true), 120_000);
		if (this.#app && this.#app.socket !== 'chrome_devtools_remote') {
			// Opera (no socket in the table): the DevTools socket the browser opened, found while it runs
			// (socketFrom), whatever it is named: Opera's own name is not one Appium lists (below).
			// Waited for on every start: a browser started again (restart, reopen) opens it anew, and
			// chromedriver asked before it listens fails. Once found, that name is the one waited for.
			const found = this.#d.sessions.socket;
			let socket: string | undefined;
			for (let i = 0; i < 40 && !socket; i++) {
				const unix = await this.#e.expr('cat /proc/net/unix');
				if (found) socket = unix.includes(`@${found}`) ? found : undefined;
				else socket = socketFrom(unix, [this.#app.package]);
				if (!socket) await this.#d.sleep(500);
			}
			if (!socket)
				throw new DeviceDied(
					`${this.#app.label} opened no DevTools socket${found ? ` (@${found} before)` : ''}${await this.#d.evidence.devtoolsReport()}${await this.#d.evidence.startEvidence()}`
				);
			this.#d.sessions.socket = socket;
		}
		if (this.#app && this.#d.sessions.socket && !appiumListsSocket(this.#d.sessions.socket)) {
			// Appium neither lists nor switches to a socket not named `<name>_devtools_remote` (Opera's
			// `com.opera.browser.devtools`, CI run 50856409011): chromedriver attaches to it by name in a
			// session of its own, as geckodriver does for Firefox, and the UiAutomator2 session stays for
			// native input, the film and the accessibility tree. That session comes first: what is in
			// front of the page until it has one (Opera's welcome) is gone past on the screen.
			await this.#d.sessions.newSession();
			await this.#pageOnSocket(this.#d.sessions.socket, url);
			const driver = await this.#ownChromedriver(this.#app, this.#d.sessions.socket);
			const channel = new WebDriverChannel(this.#d.sessions.web);
			this.#d.sessions.reached = { by: 'webdriver', channel, tabs: {}, driver };
			if (this.#setup.target.browser === 'customtabs') await this.#d.tabs.focusTab(url);
			await this.#d.tabs.adoptWindows();
			await channel.ready();
			return;
		}
		await this.#d.sessions.newSession();
		const plan = this.#d.sessions.plan();
		const end = Date.now() + 90_000;
		let context: string | null;
		for (;;) {
			const contexts = (await this.#d.sessions.native((s) => s.getAppiumContexts())).map((c) => (typeof c === 'string' ? c : c.id));
			context = pickContext(contexts, plan);
			if (context) break;
			if (Date.now() > end)
				throw new DeviceDied(`No web context for ${this.info.browser}: ${contexts.join(', ')}${await this.#d.evidence.devtoolsReport()}${await this.#d.evidence.startEvidence()}`);
			await this.#d.sleep(1000);
		}
		const channel = new WebDriverChannel(this.#d.sessions.web);
		this.#d.sessions.reached = { by: 'appium', channel, tabs: {}, context, in: 'native' };
		if (this.#setup.target.browser === 'customtabs') await this.#d.tabs.focusTab(url);
		await this.#d.tabs.adoptWindows();
		await channel.ready();
	}

	/**
	 * Waits up to 90 s for the browser's first document to reach the probe, looking every 5 s: a
	 * question over the page (a first run's welcome or terms, a permission, a system dialog) answered
	 * as screen/dialogs.ts `answer` does, then the address sent again (a browser past its welcome shows its own start
	 * page, not the one it was opened on); a browser no longer running started again. One that never
	 * gets there fails naming what it answered and what the screen showed, which is kept in the results
	 * (evidence.ts `keepScreen`) with the crash and process logs.
	 */
	async #firstDocument(probe: NonNullable<Site['probe']>, generation: number, url: string): Promise<void> {
		const end = Date.now() + 90_000;
		const done: string[] = [];
		// What each look answered.
		const answers: Answer[][] = [];
		// What was in front at each round the browser ran unanswered, and how often it was brought forward.
		const looks: (string | null)[] = [];
		let forward = 0;
		while (Date.now() < end) {
			const wait = Math.min(5000, Math.max(250, end - Date.now()));
			if (await probe.next(generation, wait).then(() => true, () => false)) {
				// Started, but not cleanly: a crash or a dialog on the way is reported, never masked.
				if (done.length) {
					const kept = await this.#d.evidence.keepScreen('start').catch(() => '');
					const why = await this.#d.evidence.saveLogs('start').catch(() => '');
					console.log(
						`::warning title=Browser start::${this.info.browser} on ${this.info.system} reached its first page only after: ${done.join(', ')}${kept}. ${why.split('\n').slice(-3).join(' | ')}`
					);
				}
				return;
			}
			if (Date.now() >= end) break;
			const answer = await this.#d.dialogs.answer().catch((error: unknown) => {
				if (isDead(error)) throw error;
				return [] as Answer[];
			});
			answers.push(answer);
			const answered = answer.map((a) => a.said);
			const running = await this.#d.running();
			const stuck = repeatedDialog(answers);
			if (stuck)
				throw new DeviceDied(`${this.info.browser} did not start: the system kept answering "${stuck}" (waited on three times)${await this.#d.evidence.startEvidence()}`);
			if (!answered.length && running) {
				// Running behind another app (the launcher, as a person would see it): brought forward as a
				// person does, opening it again, at most twice and only after two looks agree; said with
				// what was in front and what the system logged just before.
				looks.push(resumedPackage(await this.#e.sh(['dumpsys', 'activity', 'activities'], 30_000).catch(() => '')));
				// Said once: on a version whose dumpsys this does not read, the browser is never brought forward.
				if (looks.length === 2 && looks.every((look) => look === null))
					this.#notes.startNotes.push(`What is in front could not be read from dumpsys on ${this.info.system}: the browser is not brought forward`);
				if (!bringForward(looks, this.#d.pkg(), forward)) continue;
				forward++;
				const logged = await this.#e.exec(['logcat', '-d', '-b', 'events', '-t', '200'], 30_000).catch(() => '');
				const why = logged.split('\n').filter((l) => /am_(anr|crash|kill|proc_died|proc_start)|wm_(set_resumed|finish)_activity/.test(l)).slice(-4).map((l) => l.trim().slice(0, 160));
				const note = `${this.info.browser} ran behind ${looks.at(-1)}: brought forward (${forward} of 2)${why.length ? `; the system logged before: ${why.join(' | ')}` : ''}`;
				this.#notes.startNotes.push(note);
				done.push(note);
				looks.length = 0;
				await this.#e.sh(this.intent(url, false), 30_000).catch((error: unknown) => {
					if (isDead(error)) throw error;
				});
				continue;
			}
			done.push(...answered, ...(running ? [] : ['started again, no longer running']));
			this.#notes.startNotes.push(...answered, ...(running ? [] : ['started again, no longer running']));
			// `am start -W` waits for the activity to draw, which a browser stuck starting never does:
			// the wait goes on, the probe tells.
			await this.#e.sh(this.intent(url, false), 30_000).catch((error: unknown) => {
				if (isDead(error)) throw error;
			});
		}
		throw new DeviceDied(
			`${this.info.browser} opened no page that the probe could reach in 90 s` +
				`${done.length ? `; done meanwhile: ${done.join(', ')}` : ''}${await this.#d.evidence.startEvidence()}`
		);
	}

	/**
	 * chromedriver's own session on a DevTools socket Appium does not list, attached to the browser the
	 * intent started. Its driver: the target's pinned one (pins.ts `chromedriverPinFor`), else the one
	 * releases.lock.json pins for the Chromium milestone the socket itself names (`/json/version`).
	 * Its log goes to the configuration's results, as Appium's chromedriver log goes to Appium's.
	 */
	async #ownChromedriver(app: BrowserApp, socket: string): Promise<Driver> {
		const pin = chromedriverPinFor(this.#setup.target);
		let driver: { executable: string; disableBuildCheck: boolean } | undefined = pin && {
			executable: await pinnedChromedriver(pin, this.#setup.cache),
			disableBuildCheck: pin.disableBuildCheck
		};
		if (!driver) {
			const version = (await this.#e.devtools(socket, '/json/version').catch((error: unknown) => {
				throw new DeviceDied(`${app.label}'s DevTools socket @${socket} does not answer: ${messageOf(error)}`, { cause: error });
			})) as Record<string, unknown>;
			const milestone = chromiumMilestone(version);
			if (!milestone) throw new DeviceDied(`${app.label}'s DevTools socket @${socket} names no Chromium version: ${JSON.stringify(version)}`);
			driver = { executable: await lockedChromedriver(milestone, this.#setup.cache), disableBuildCheck: false };
		}
		const results = this.#setup.results;
		if (results) await mkdir(results, { recursive: true });
		const server = await startChromedriver(driver.executable, driver.disableBuildCheck, ...(results ? [join(results, 'chromedriver.log')] : []));
		try {
			const browser = await remote({
				hostname: '127.0.0.1',
				port: server.port,
				path: '/',
				capabilities: chromedriverCapabilities({ serial: this.#setup.emulator.serial, app, socket }) as WebdriverIO.Capabilities,
				connectionRetryCount: 0,
				connectionRetryTimeout: 300_000,
				logLevel: 'warn'
			});
			return { browser, server, name: 'chromedriver' };
		} catch (error) {
			await server[Symbol.asyncDispose]();
			throw new DeviceDied(
				`chromedriver could not attach to ${app.label} on @${socket}: ${messageOf(error)}${await this.#d.evidence.socketEvidence(socket)}${await this.#d.evidence.startEvidence()}`,
				{ cause: error }
			);
		}
	}

	/**
	 * Waits for a page on a DevTools socket chromedriver attaches to by itself, which it gives up on
	 * after 60 s without one ("unable to discover open pages"), looking every 2 s: a browser's first-run
	 * welcome gone past declining what it offers (`welcomeStep`: Opera's opens no tab until it is), any
	 * other question over the page answered as screen/dialogs.ts `answer` does, then the address sent again; a browser
	 * no longer running started again. What was done is said, never silent; one that never shows a
	 * page fails with what the socket and the screen showed.
	 * - The wait follows progress: 90 s without a new step (the probe's first-document wait,
	 *   `#firstDocument`), at most `STEPS` steps. Opera 105's welcome took nine steps on a loaded
	 *   emulator (System UI's "isn't responding" closed, "Next" four times, its data consent, "Start
	 *   browsing"), 11 to 15 s a round with the screen's dump (Opera30 under WSL): about two minutes,
	 *   over any fixed 90 s. A page ends the wait at once: the time is spent only where the start
	 *   would otherwise fail, and chromedriver's own 60 s come after.
	 */
	async #pageOnSocket(socket: string, url: string): Promise<void> {
		/** The most steps a start may take: twice the nine of Opera's longest welcome seen. */
		const STEPS = 18;
		let end = Date.now() + 90_000;
		const done: string[] = [];
		const pkg = this.#d.pkg();
		// Rounds with nothing to answer since the last answer: the address goes again after two of
		// them (a browser past its welcome may open it by itself: Opera 105 does).
		let quiet = 0;
		for (;;) {
			const list = await this.#e.devtools(socket, '/json/list').catch(() => []);
			if (Array.isArray(list) && list.some((t) => (t as { type?: unknown }).type === 'page')) break;
			if (Date.now() > end || done.length > STEPS)
				throw new DeviceDied(
					`${this.info.browser} showed no page on @${socket}${done.length > STEPS ? ` after ${done.length} steps` : ' in 90 s since its last step'}${done.length ? `; done meanwhile: ${done.join(', ')}` : ''}${await this.#d.evidence.socketEvidence(socket)}${await this.#d.evidence.startEvidence()}`
				);
			// The system's "isn't responding" dialog first (screen/dialogs.ts `answer`): Opera's welcome under it is still in
			// the tree, and a tap meant for it lands on the dialog's dimmed backdrop.
			const nodes = await this.#d.sessions.tree().catch(() => [] as UiNode[]);
			const stuck = notResponding(nodes, [this.info.browser, this.#app?.label ?? '']);
			const step = stuck ? null : welcomeStep(nodes, pkg);
			const answered = step
				? [`${this.info.browser}'s welcome: "${step.label}"`]
				: await this.#d.dialogs.answer().then(
						(answers) => answers.map((a) => a.said),
						(error: unknown) => {
							if (isDead(error)) throw error;
							return [] as string[];
						}
					);
			if (step) {
				const at = middle(step.node.bounds);
				await this.#e.tap(at.x, at.y);
			}
			const running = await this.#d.running();
			done.push(...answered, ...(running ? [] : ['started again, no longer running']));
			if (answered.length || !running) end = Date.now() + 90_000;
			quiet = answered.length ? 0 : quiet + 1;
			if (!running || (done.length && quiet === 2))
				await this.#e.sh(this.intent(url, false), 30_000).catch((error: unknown) => {
					if (isDead(error)) throw error;
				});
			await this.#d.sleep(2000);
		}
		if (done.length) {
			const kept = await this.#d.evidence.keepScreen('start').catch(() => '');
			console.log(`::warning title=Browser start::${this.info.browser} on ${this.info.system} showed its page only after: ${done.join(', ')}${kept}`);
		}
	}
}
