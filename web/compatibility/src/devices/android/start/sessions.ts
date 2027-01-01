// The sessions a device is driven through: UiAutomator2's in Appium, with its two contexts, and the driver's own where the
// page is reached beside it. One command at a time, and none left over from a session that has ended.
import { remote } from 'webdriverio';
import { Timeout, within } from '../../../time.ts';
import { DeviceDied, type DeviceInfo } from '../../device.ts';
import type { Emulator } from '../adb.ts';
import type { BrowserApp } from '../browsers.ts';
import { appiumCapabilities, type SessionPlan } from '../capabilities.ts';
import { APPIUM, chromedriverDir, pinnedChromedriver, type DriverServer } from '../drivers.ts';
import { checkLease } from '../lease.ts';
import type { AndroidSetup, Common, Notes } from '../parts.ts';
import { chromedriverPinFor } from '../pins.ts';
import { contextBack } from '../contextBack.ts';
import { classify, contextGone, pageGone, type PageChannel } from '../page.ts';
import { parseHierarchy, type UiNode } from '../ui.ts';
import type { Evidence } from '../evidence.ts';
import { Tabs, tabs } from '../page/tabs.ts';

/** What they ask of the device. */
interface SessionsNeeds {
	readonly evidence: Pick<Evidence, 'keepSessionLogs'>;
	readonly tabs: Pick<Tabs, 'mainHandle' | 'currentHandle'>;
	running(): Promise<boolean>;
	sleep(ms: number): Promise<void>;
}

/** The sessions of one start of the browser, and the channel to its page. */
export class Sessions {
	readonly #setup: AndroidSetup;
	readonly #e: Emulator;
	readonly #app?: BrowserApp;
	readonly info: DeviceInfo;
	readonly #notes: Notes;
	readonly #d: SessionsNeeds;
	socket?: string;
	session?: WebdriverIO.Browser;
	/**
	 * The page's WebDriver session outside Appium, with its driver process: geckodriver's for Firefox,
	 * chromedriver's for a socket Appium does not list. None: the page is in Appium's web context.
	 */
	own?: { browser: WebdriverIO.Browser; server: DriverServer; name: 'geckodriver' | 'chromedriver' };
	page?: PageChannel;
	webContext: string | null = null;
	#inWeb = false;
	/** Session commands, one at a time; each epoch (one session) has its own queue. */
	#queue: Promise<unknown> = Promise.resolve();
	#epoch = 0;
	/** The pinned chromedriver the sessions use, once unpacked (pins.ts `chromedriverPinFor`). */
	#chromedriver?: { executable: string; disableBuildCheck: boolean };

	constructor(common: Common, device: SessionsNeeds) {
		this.#setup = common.setup;
		this.#e = common.e;
		this.#app = common.app;
		this.info = common.info;
		this.#notes = common.notes;
		this.#d = device;
	}

	/**
	 * Runs session work one at a time, so a context switch never meets another command. Work queued
	 * for an earlier session, or by an abandoned scenario, does not run. Work still running after
	 * `limit` frees the queue and counts as a wedged driver.
	 */
	exclusive<T>(work: () => Promise<T>, limit = 120_000): Promise<T> {
		const epoch = this.#epoch;
		const run = this.#queue.then(async () => {
			checkLease('A session command');
			if (epoch !== this.#epoch) throw new DeviceDied('The session this command was for has ended');
			try {
				return await within(work, limit, 'The driver');
			} catch (error) {
				if (error instanceof Timeout) throw new DeviceDied(error.message, { cause: error });
				throw error;
			}
		});
		this.#queue = run.catch(() => {});
		return run.then((value) => {
			checkLease('A session command');
			return value;
		});
	}

	web = <T>(work: (browser: WebdriverIO.Browser) => Promise<T>, limit?: number): Promise<T> => {
		const own = this.own;
		const session = this.session;
		const epoch = this.#epoch;
		const want = tabs.getStore()?.handle ?? this.#d.tabs.mainHandle;
		return this.exclusive(async () => {
			let browser: WebdriverIO.Browser;
			if (own) browser = own.browser;
			else {
				if (!session) throw new DeviceDied('The Appium session is gone');
				if (!this.webContext) throw new DeviceDied('The browser has no page to drive');
				if (!this.#inWeb) {
					const context = this.webContext;
					const away = await contextBack({
						change: () => session.switchAppiumContext(context),
						gone: contextGone,
						running: () => this.#d.running(),
						sleep: (ms) => this.#d.sleep(ms)
					}).catch((error: unknown) => {
						throw this.#lost(error, true);
					});
					if (away !== undefined) {
						const line = `Appium listed no page for ${this.info.browser}, which was running, for ${away} ms`;
						console.log(`::notice title=Page not listed::${this.info.system}: ${line}`);
						this.#notes.actionNotes.push(line);
					}
					// A switch that finishes after the session was replaced says nothing about the new one.
					if (epoch !== this.#epoch) throw new DeviceDied('The session this command was for has ended');
					this.#inWeb = true;
				}
				browser = session;
			}
			// A lost page is a dead browser: the scenario fails on it, and the browser is restarted.
			const ownTab = !want || want === this.#d.tabs.mainHandle;
			try {
				// The tab this call is for: switching brings it to the front, where native input reaches it.
				if (want && want !== this.#d.tabs.currentHandle) {
					await browser.switchToWindow(want);
					if (epoch === this.#epoch) this.#d.tabs.currentHandle = want;
				}
				return await work(browser);
			} catch (error) {
				throw this.#lost(error, ownTab);
			}
		}, limit);
	};

	/** A WebDriver error as DeviceDied when it means the device's page is gone (page.ts `pageGone`). */
	#lost(error: unknown, ownTab: boolean): unknown {
		const why = pageGone(error, ownTab);
		return why ? new DeviceDied(`${this.info.browser}: ${why}`, { cause: error }) : error;
	}

	native<T>(work: (session: WebdriverIO.Browser) => Promise<T>, limit?: number): Promise<T> {
		const session = this.session;
		const epoch = this.#epoch;
		return this.exclusive(async () => {
			if (!session) throw new DeviceDied('The Appium session is gone');
			if (this.#inWeb) {
				await session.switchAppiumContext('NATIVE_APP');
				if (epoch !== this.#epoch) throw new DeviceDied('The session this command was for has ended');
				this.#inWeb = false;
			}
			return work(session);
		}, limit).catch((error) => {
			throw classify(error, 'The UiAutomator2 session');
		});
	}

	/** `mobile:` commands, which UiAutomator2 runs in either context. */
	mobile<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
		const session = this.session;
		return this.exclusive(async () => {
			if (!session) throw new DeviceDied('The Appium session is gone');
			return session.execute(`mobile: ${name}`, args) as Promise<T>;
		}).catch((error) => {
			throw classify(error, `mobile: ${name}`);
		});
	}

	plan(): SessionPlan {
		return {
			serial: this.#setup.emulator.serial,
			// A page driven outside Appium leaves the UiAutomator2 session native only.
			driving: this.#setup.driving === 'geckodriver' || this.own ? 'probe' : this.#setup.driving,
			app: this.#setup.target.browser === 'webview' ? undefined : this.#app,
			socket: this.socket,
			chromedriverDir: chromedriverDir(this.#setup.cache),
			chromedriver: this.#chromedriver
		};
	}

	/** A new UiAutomator2 session, for a new epoch: commands queued for the old one never run. */
	async newSession(): Promise<void> {
		if (this.session) return;
		const pin = this.#setup.driving === 'chromedriver' ? chromedriverPinFor(this.#setup.target) : undefined;
		if (pin && !this.#chromedriver) this.#chromedriver = { executable: await pinnedChromedriver(pin, this.#setup.cache), disableBuildCheck: pin.disableBuildCheck };
		// The device's clock as the attempt begins, for its log of the attempt (`logcat -T`).
		const since = (await this.#e.sh(['date', '+%m-%d %H:%M:%S.000']).catch(() => '')).trim();
		const session = await remote({
			hostname: APPIUM.host,
			port: APPIUM.port,
			path: '/',
			capabilities: appiumCapabilities(this.plan()) as WebdriverIO.Capabilities,
			connectionRetryCount: 0,
			connectionRetryTimeout: 300_000,
			logLevel: 'warn'
		}).catch(async (error: Error) => {
			const kept = await this.#d.evidence.keepSessionLogs(since);
			throw new DeviceDied(`The UiAutomator2 session did not start: ${error.message}${kept}`, { cause: error });
		});
		try {
			checkLease('Starting the session');
		} catch (error) {
			// The scenario ran out of time meanwhile: a session nobody holds would stay on the device.
			await this.#end('the Appium session', session);
			throw error;
		}
		this.session = session;
		this.#inWeb = false;
	}

	/**
	 * Ends the sessions. The epoch moves on first, so commands still queued for the old session fail
	 * instead of reaching the new one, and the new session starts with a queue of its own.
	 */
	async teardown(): Promise<void> {
		this.#epoch++;
		this.#queue = Promise.resolve();
		const own = this.own;
		const session = this.session;
		this.own = undefined;
		this.session = undefined;
		this.webContext = null;
		this.#inWeb = false;
		this.#d.tabs.mainHandle = this.#d.tabs.currentHandle = undefined;
		this.page = undefined;
		if (own) {
			await this.#end(own.name, own.browser);
			await own.server[Symbol.asyncDispose]();
		}
		if (session) await this.#end('the Appium session', session);
	}

	/** Ends a session, waited for 30 s at most; one already gone is as good as ended. */
	async #end(what: string, session: WebdriverIO.Browser): Promise<void> {
		await within(() => session.deleteSession(), 30_000, `Ending ${what}`).catch(() => {});
	}

	/** The page channel of the tab the call is for: an opened tab's, or this device's own. */
	channel(): PageChannel {
		const tab = tabs.getStore()?.channel;
		if (tab) return tab;
		// An error, not a skip: the first page call added to this path must not pass its check in silence.
		if (this.#setup.driving === 'native')
			throw Error(`${this.info.browser} ${this.info.browserVersion} is older than the app supports: no driver or probe reaches its page, only its screen is read`);
		if (!this.page) throw new DeviceDied('The browser is not running');
		return this.page;
	}

	async tree(): Promise<UiNode[]> {
		return parseHierarchy(await this.native((s) => s.getPageSource()));
	}
}
