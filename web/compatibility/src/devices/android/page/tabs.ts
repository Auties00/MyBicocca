// The browser's tabs: the device's own, those the page opens, and what becomes of them between scenarios.
import { DeviceDied, type Device, type DeviceInfo } from '../../device.ts';
import { pickOpened, type NewTab } from '../../opened.ts';
import type { Emulator } from '../adb.ts';
import type { BrowserApp } from '../browsers.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { sameLease } from '../lease.ts';
import type { AndroidSetup, Common, Notes } from '../parts.ts';
import type { Handles, Reached } from '../start/reached.ts';
import { afterRebuild, Claims, isDead, openedDocument, ProbeChannel, WebDriverChannel, type PageChannel } from '../page.ts';
import { tabsOpen, type UiNode } from '../ui.ts';
import { closeTabs, inNoTab, numbersTabs, TabStuck } from '../closeTabs.ts';
import { BACK } from '../keys.ts';

/**
 * The tab the current call drives, for a device `opened` returned: its window handle (WebDriver) or
 * its probe channel, bound to its document. None for the device's own tab.
 */
export const tabs = new AsyncLocalStorage<{ handle?: string; channel?: PageChannel }>();
/**
 * Why the WebView test app has no `opened`: its WebView does not enable multiple windows (as most
 * apps' do not), so `window.open` loads the address in the same view and the opener is gone.
 */
const ONE_WINDOW =
	'The WebView test app cannot open a second window: multiple windows are not enabled in its WebView, so window.open loads the address in the same view and the opener is gone';

/** What they ask of the device. */
interface TabsNeeds {
	device(): Device;
	/** How the device's own page is reached, where it is. */
	reached(): Reached | undefined;
	/** The channel of the tab a call is for. */
	channel(): PageChannel;
	/** The browser's DevTools socket, where it was looked for. */
	socket(): string | undefined;
	web<T>(work: (browser: WebdriverIO.Browser) => Promise<T>): Promise<T>;
	tree(): Promise<UiNode[]>;
	pkg(): string;
	running(): Promise<boolean>;
	sleep(ms: number): Promise<void>;
	open(url: string): Promise<void>;
}

/** The tabs of one browser, by the driver's handles and, for the probe, by the documents bound to its devices. */
export class Tabs {
	readonly #setup: AndroidSetup;
	readonly #e: Emulator;
	readonly #app?: BrowserApp;
	readonly info: DeviceInfo;
	readonly #notes: Notes;
	readonly #d: TabsNeeds;
	/** WebDriver: the tabs there at start. */
	#startHandles = new Set<string>();
	/** Every tab known not to be a new one: those at start and those `opened` already returned. */
	#known = new Set<string>();
	/** Pages the browser keeps in no tab that were named in the log (`#tabsOf`). */
	readonly #noTabs = new Set<string>();
	/** Whether this browser's own list gave its tab a number, read as the driver took it (`#tabsOf`). */
	#numbered = false;
	/** The probe: the documents bound to this browser's devices (this one's, and its opened tabs'). */
	readonly claims = new Claims();
	/** When the last action that may open a tab began (a press, a key, a navigation). */
	actionAt = 0;

	constructor(common: Common, device: TabsNeeds) {
		this.#setup = common.setup;
		this.#e = common.e;
		this.#app = common.app;
		this.info = common.info;
		this.#notes = common.notes;
		this.#d = device;
	}

	/** The handles of a page a driver reaches; none for the probe, and with no page. */
	get #handles(): Handles | undefined {
		const reached = this.#d.reached();
		return reached?.by === 'probe' ? undefined : reached?.tabs;
	}

	/** The tab the driver is on is this device's own; every tab there now is not a new one. */
	async adoptWindows() {
		const handles = this.#handles;
		const [handle, all] = await this.#d.web(async (b) => [await b.getWindowHandle(), await b.getWindowHandles()] as const);
		if (handles) handles.main = handles.current = handle;
		this.#startHandles = new Set(all);
		this.#known = new Set(all);
		this.#numbered = numbersTabs(await this.#pages(), handle);
		if (this.#app?.engine === 'chromium') console.log(`${this.info.browser}'s own list ${this.#numbered ? 'numbers its tabs: a page of its own in no tab is told from them' : 'gives its tabs no numbers: every page counts as a tab'}`);
	}

	/** What the browser's DevTools socket lists on `/json/list`; undefined where it could not be read. */
	async #pages(): Promise<unknown> {
		// Chrome's socket has a name of its own (browsers.ts); only another browser's is looked for (start/sessions.ts `socket`).
		const socket = this.#d.socket() ?? this.#app?.socket;
		for (let attempt = 1; socket && attempt <= 3; attempt++) {
			const list = await this.#e.devtools(socket, '/json/list').catch(() => undefined);
			if (list !== undefined) return list;
			await this.#d.sleep(1000);
		}
		return undefined;
	}

	/** WebDriver's tabs with their addresses. */
	async #addresses(handles: string[]): Promise<NewTab[]> {
		const found: NewTab[] = [];
		for (const id of handles)
			found.push({ id, url: await tabs.run({ handle: id }, () => this.#d.web((b) => b.getUrl())).catch(() => undefined) });
		return found;
	}

	/**
	 * Those of the driver's handles that are tabs, without the pages the browser keeps for itself (`inNoTab`).
	 * Asked each time there is one, and never remembered: such a page may become a tab later.
	 */
	async #tabsOf(handles: string[], main = this.#handles?.main): Promise<string[]> {
		if (!handles.length || !main) return handles;
		const own = inNoTab(await this.#pages(), main, handles, this.#numbered);
		for (const handle of own)
			if (!this.#noTabs.has(handle)) {
				this.#noTabs.add(handle);
				console.log(`${this.info.browser} keeps a page of its own that is in no tab (${handle}): left alone`);
			}
		return handles.filter((h) => !own.includes(h));
	}

	/**
	 * The tab the last action opened, as a device of its own once its document is interactive: the
	 * tab that was not there before, found by comparing the tabs then and now. Its calls run in that
	 * tab (brought to the front, so native input reaches it) under the same lease.
	 * - WebDriver (chromedriver, geckodriver; Custom Tabs hosted by Chrome, whose new tab opens
	 *   in the host browser): window handles.
	 * - The probe: the document that connected after the action and that no device holds; the new
	 *   device is bound to it, and this one keeps its own, so both stay drivable while the tab is open
	 *   and after it closes.
	 * - The WebView test app: it cannot open a second window (ONE_WINDOW).
	 */
	async opened(expect?: RegExp): Promise<Device> {
		if (this.#setup.target.browser === 'webview') throw Error(ONE_WINDOW);
		const page = this.#d.channel();
		const end = Date.now() + 30_000;
		if (page instanceof WebDriverChannel) {
			let chosen: NewTab | undefined;
			for (;;) {
				const all = await this.#d.web((b) => b.getWindowHandles());
				const fresh = await this.#tabsOf(all.filter((h) => !this.#known.has(h)));
				// Several new tabs are told apart by their addresses, against the path the step expects.
				chosen = fresh.length > 1 ? pickOpened(await this.#addresses(fresh), expect) : fresh.length ? { id: fresh[0] } : undefined;
				if (chosen) break;
				if (Date.now() > end)
					throw Error(fresh.length ? `${fresh.length} new tabs opened in ${this.info.browser}, none with an address` : `No new tab opened in ${this.info.browser} (${all.length} tabs, none new)`);
				await this.#d.sleep(300);
			}
			const handle = chosen.id;
			this.#known.add(handle);
			await tabs.run({ handle }, () => page.ready());
			return sameLease(this.#d.device() as Device, (work) => tabs.run({ handle }, work));
		}
		// The probe: the document that connected after the action and that no device holds (the opener
		// keeps its own), bound to a device of its own; the opener stays drivable all along.
		if (!(page instanceof ProbeChannel)) throw Error(`${this.info.browser} has no way to reach a second tab`);
		const since = this.actionAt;
		let doc: string | undefined;
		for (;;) {
			page.resolve();
			doc = openedDocument(page.probe.documents(), this.claims, since);
			if (doc) break;
			if (Date.now() > end) throw Error(`No new tab's document connected in ${this.info.browser}`);
			await this.#d.sleep(300);
		}
		const child = new ProbeChannel(page.probe, () => this.#d.running(), this.claims, doc);
		await child.call('url', [], { again: true, timeout: 30_000 });
		return sameLease(this.#d.device() as Device, (work) => tabs.run({ channel: child }, work));
	}

	/**
	 * Closes the tabs the scenario opened (between scenarios), back on this device's own. A tab that
	 * does not close holds a renderer that stopped answering ("failed to close window in 20 seconds",
	 * "Timed out receiving message from renderer"): the browser is taken for dead, once, and restarted,
	 * rather than every later reset waiting 20 s on it again (CI run 50965071702: 526 resets on
	 * android-32-phone-chrome, from a scenario on, each 20 s longer).
	 */
	async closeOpened(): Promise<void> {
		const reached = this.#d.reached();
		const handles = this.#handles;
		if (handles?.main) {
			const main = handles.main;
			const extra = await this.#tabsOf((await this.#d.web((b) => b.getWindowHandles())).filter((h) => !this.#startHandles.has(h)));
			// What the driver says when one would not close tells a tab closed under it (Chrome building its
			// tab again after a setting) from one that stays (closeTabs.ts).
			const notes = await closeTabs(
				{
					handles: () => this.#d.web((b) => b.getWindowHandles()),
					close: (handle) => tabs.run({ handle }, () => this.#d.web((b) => b.closeWindow())),
					address: (handle) => tabs.run({ handle }, () => this.#d.web((b) => b.getUrl())),
					noTab: async (handle) => (await this.#tabsOf([handle])).length === 0,
					sleep: (ms) => this.#d.sleep(ms)
				},
				extra,
				isDead
			).catch((error: unknown) => {
				if (!(error instanceof TabStuck)) throw error;
				throw new DeviceDied(
					`A tab the last scenario opened does not close: ${error.message} (the device's tab ${main}, opened by the scenario ${extra.join(', ')})`,
					{ cause: error }
				);
			});
			for (const note of notes) {
				console.warn(note);
				this.#notes.resetNotes.push(note);
			}
			handles.current = undefined;
			await tabs.run({ handle: main }, () => this.#d.web((b) => b.getWindowHandle()));
			this.#known = new Set(this.#startHandles);
			return;
		}
		if (reached?.by === 'probe') {
			const page = reached.channel;
			// The newest tab is in front: back closes a tab opened with no history of its own.
			const own = page.resolve();
			for (let i = 0; i < 5 && page.probe.documents().some((d) => d.id !== own); i++) {
				await this.#e.keyevent(BACK);
				await this.#d.sleep(700);
			}
			const left = page.probe.documents().filter((d) => d.id !== page.resolve());
			if (left.length) console.warn(`${left.length} tabs opened by the scenario stayed open: ${left.map((d) => d.url).join(', ')}`);
			const count = tabsOpen(await this.#d.tree(), this.#d.pkg());
			if (count !== null && count > 1) console.warn(`${this.info.browser} has ${count} tabs open after the scenario (${page.describe()})`);
			this.claims.keepOnly(page.doc);
	}
	}

	/** Chromedriver sees every tab of the host browser: the Custom Tab is the one with the address. */
	async focusTab(url: string) {
		const end = Date.now() + 30_000;
		for (;;) {
			const found = await this.#d.web(async (b) => {
				for (const handle of await b.getWindowHandles()) {
					await b.switchToWindow(handle);
					if ((await b.getUrl()).startsWith(url.split('#')[0])) return true;
				}
				return false;
			});
			if (found) return;
			if (Date.now() > end) throw Error(`No tab of ${this.#app!.label} shows ${url}`);
			await this.#d.sleep(500);
		}
	}

	/** A new tab first, or closing the only one would leave the driver without a page. */
	async replaceTab(url: string): Promise<void> {
		const at = this.#handles!;
		const old = at.main!;
		const { handle } = await this.#d.web((b) => b.createWindow('tab'));
		await this.#d.web((b) => b.closeWindow());
		at.main = handle;
		at.current = undefined;
		for (const handles of [this.#startHandles, this.#known]) {
			handles.delete(old);
			handles.add(handle);
		}
		await this.#d.open(url);
	}

	/**
	 * Chrome builds its tab again when the system's font size changes (Chrome 138 on Android 9,
	 * Repro28): the driver's handle for it goes, and for a moment no tab is listed at all. Every
	 * later call found "The browser's own tab is gone" (CI run 51320866412, the text size scenarios).
	 * Waited for, up to 15 s, the one tab there then is taken as the device's own; with more than one,
	 * which is the page's cannot be told, and the device is lost. Followed after a move of the bar
	 * too, in case: no rebuild was seen for one. `why` names what was changed, for the log.
	 */
	async followRebuiltTab(why: string, rebuilds = false): Promise<void> {
		const handles = this.#handles;
		if (!handles?.main) return;
		const before = handles.main;
		handles.main = undefined;
		try {
			const end = Date.now() + 15_000;
			// For a moment the browser may have no tab at all: a page it keeps for itself, alone in the list then, is not followed.
			const tabsListed = async () => this.#tabsOf(await this.#d.web((b) => b.getWindowHandles()), before);
			let listed = await tabsListed();
			let next = afterRebuild(before, listed, rebuilds);
			while (next === 'wait' && Date.now() < end) {
				await this.#d.sleep(500);
				listed = await tabsListed();
				next = afterRebuild(before, listed, rebuilds);
			}
			// Built again for certain, yet the old view stayed listed all along: said, and kept.
			if (next === 'wait' && listed.includes(before)) {
				console.warn(`${this.info.browser} was to build its view again as ${why}, and its old one stayed listed 15 s: the driver keeps it`);
				next = 'keep';
			}
			if (next === 'keep') {
				handles.main = before;
				return;
			}
			if (next === 'wait' || 'lost' in next)
				throw new DeviceDied(`${this.info.browser} built its tabs again as ${why}, and has ${next === 'wait' ? 0 : next.lost}: which is the page's is not known`);
			const tab = next.follow;
			handles.current = undefined;
			await this.#d.web((b) => b.switchToWindow(tab));
			await this.adoptWindows();
			console.log(`${this.info.browser} built its tab again as ${why}: the driver follows the new one`);
		} finally {
			handles.main ??= before;
		}
	}
}
