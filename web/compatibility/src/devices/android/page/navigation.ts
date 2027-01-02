// The page's addresses: opened by the suite, and gone back and forth between as a person does.
import { DeviceDied, type DeviceInfo } from '../../device.ts';
import type { Emulator } from '../adb.ts';
import type { BrowserApp } from '../browsers.ts';
import { checkpoint } from '../../../core/lease.ts';
import type { AndroidSetup, Common, Notes } from '../parts.ts';
import { menu, type BrowserUi } from '../browserUi.ts';
import { addressOf, classify, historyMovesOf, isDead, traversed, WebDriverChannel, type PageChannel } from '../page.ts';
import { firstLine } from '../../../errors.ts';
import { barBetweenPages } from '../barOverPage.ts';
import type { Evidence } from '../evidence.ts';
import { BACK } from '../keys.ts';
import { Tabs, tabs } from './tabs.ts';
import type { Scroll } from '../input/scroll.ts';
import type { Stance } from '../screen/stance.ts';

/**
 * The text of one of the browser's own pages (`chrome://version`, `chrome://policy`), shadow roots
 * included. Those pages carry no page bundle, so this one fixed script reads them; it is sent to the
 * browser's own pages only (`inspect` refuses any other address), never to the app's, which are
 * reached through `window.__ci` alone.
 */
export const BROWSER_PAGE_TEXT =
	'function t(n){var s="";if(n.shadowRoot)s+=t(n.shadowRoot);for(var c=n.firstChild;c;c=c.nextSibling){' +
	'if(c.nodeType===3)s+=c.nodeValue;else if(c.nodeType===1&&c.tagName!=="STYLE"&&c.tagName!=="SCRIPT")s+=t(c)+"\\n";}return s;}' +
	'return t(document.documentElement).replace(/\\n\\s*\\n+/g,"\\n");';

/** What it asks of the device. */
interface NavigationNeeds {
	readonly evidence: Pick<Evidence, 'keepScreen'>;
	readonly tabs: Pick<Tabs, 'actionAt'>;
	readonly scroll: Pick<Scroll, 'barCanLie' | 'barFoldedAtFoot' | 'barHeight' | 'barMoved' | 'barOver' | 'barStays'>;
	readonly stance: Pick<Stance, 'hideKeyboard'>;
	/** The browser's own UI, as browserUi.ts drives it. */
	readonly ui: BrowserUi;
	pkg(): string;
	running(): Promise<boolean>;
	/** The command that brings the browser to an address. */
	intent(url: string, fresh: boolean): string[];
	channel(): PageChannel;
	web<T>(work: (browser: WebdriverIO.Browser) => Promise<T>): Promise<T>;
	sleep(ms: number): Promise<void>;
}

/** Where the browser's page goes. */
export class Navigation {
	readonly #setup: AndroidSetup;
	readonly #e: Emulator;
	readonly #app?: BrowserApp;
	readonly info: DeviceInfo;
	readonly #notes: Notes;
	readonly #d: NavigationNeeds;

	constructor(common: Common, device: NavigationNeeds) {
		this.#setup = common.setup;
		this.#e = common.e;
		this.#app = common.app;
		this.info = common.info;
		this.#notes = common.notes;
		this.#d = device;
	}

	async open(url: string): Promise<void> {
		const between = new URL(url).pathname === '/__ci/blank';
		// Left with the bar folded at the foot, the next page is drawn a bar's height low, and nothing tells it there.
		const folded = between && (await this.#d.scroll.barFoldedAtFoot());
		await this.#goTo(url);
		if (!between || !(folded || (await this.#d.scroll.barCanLie()))) return;
		let first = folded;
		const said = await barBetweenPages({
			foot: folded,
			over: async () => {
				if (!folded) return this.#d.scroll.barOver();
				const over = first || (await this.#d.scroll.barFoldedAtFoot()) ? await this.#d.scroll.barHeight() : undefined;
				first = false;
				return over;
			},
			tall: () => this.#goTo(new URL('/__ci/plain', url).href),
			scroll: () => this.#d.scroll.barMoved(),
			blank: () => this.#goTo(url)
		});
		if (!said) return;
		console.log(`::notice title=Address bar over the page::${this.info.browser}: ${said}`);
		this.#notes.actionNotes.push(said);
	}

	async #goTo(url: string): Promise<void> {
		this.#d.tabs.actionAt = Date.now();
		// No page to ask: the address goes by intent, as a link from another app does.
		if (this.#setup.driving === 'native') {
			await this.#e.sh(this.#d.intent(url, false), 60_000);
			return;
		}
		const page = this.#d.channel();
		if (page instanceof WebDriverChannel) {
			// A person who types another address takes the focus out of the page's field first. Without that Opera 105
			// gave the next pages no key for minutes, though they had the focus (android-30-phone-opera-2, CI run
			// 53017330283: 15 scenarios; run 53057527966: 2 jobs of 2 without this, 0 of 2 with it).
			if (this.#app?.name === 'opera') await page.call('blur', [], { timeout: 3000 }).catch(() => {});
			await this.#d.web((b) => b.url(url)).catch((error) => {
				throw classify(error, `Opening ${url}`);
			});
			await page.ready();
			return;
		}
		// The probe: the page goes there itself (`go`), in its own tab. Only with no document to ask
		// (a crashed tab) does an intent bring the address, which a browser may open in another tab.
		const before = await page.document();
		const connected = await page.call('url', [], { timeout: 5000 }).then(
			() => true,
			() => false
		);
		if (connected) await page.call('go', [url], { timeout: 10_000 }).catch(() => {});
		else if (!tabs.getStore()) await this.#e.sh(this.#d.intent(url, false), 120_000);
		else throw Error(`Opening ${url}: the opened tab's document is gone`);
		await page.next(before, 60_000).catch(async (error: Error) => {
			if (!(await this.#d.running())) throw new DeviceDied(`The browser stopped while opening ${url}`);
			// The suite's own blank page needs neither the app nor the network: a tab that does not
			// leave for it is wedged, and stays so (Firefox 115 after the map: 204 scenarios of 60 s
			// each, to the job's timeout, in CI run 50965071702). The browser is restarted instead.
			if (new URL(url).pathname === '/__ci/blank') {
				// The browser's processes as they are now: a renderer that stays busy holds the tab.
				const top = await this.#e.sh(['top', '-b', '-n', '1', '-o', 'PID,%CPU,S,ARGS']).catch(() => '');
				const own = top.split('\n').filter((line) => line.includes(this.#d.pkg())).map((line) => line.trim().replace(/\s+/g, ' '));
				// Whether the document the tab left still runs: Firefox's location of a window it has not torn
				// down reads its tab's new address (the onboarding after the sign-in flow, Firefox 162 on the API
				// 28 emulator: the sign-in page still answered, at the blank page's address, 800 s after it
				// connected, and the blank page never connected).
				const answers = await page.call('url', [], { timeout: 5000 }).then(
					(at) => `the document before still answers, at ${String(at)}`,
					(why: unknown) => `the document before does not answer (${firstLine(why)})`
				);
				throw new DeviceDied(
					`The tab does not leave for the blank page: ${error.message}; ${answers}; its processes: ${own.join(' | ') || 'none'}${await this.#d.evidence.keepScreen('wedged')}`
				);
			}
			throw Error(`Opening ${url}: ${error.message}`);
		});
		const at = (await page.call('url', [], { again: true, timeout: 30_000 })) as string;
		if (new URL(at).pathname !== new URL(url).pathname) throw Error(`Opening ${url} reached ${at}`);
		checkpoint();
	}

	async back(): Promise<void> {
		// With the keyboard up, back only puts the keyboard away.
		if (await this.#e.keyboardShown()) await this.#d.stance.hideKeyboard();
		const page = this.#d.channel();
		const before = await page.document();
		const from = await addressOf(page);
		const movesBefore = (await historyMovesOf(page))?.outside;
		await this.#e.keyevent(BACK);
		const how = await traversed(page, before, from, 'Back', { movesBefore });
		// For a student, a Back that seems to do nothing: said wherever it happens.
		if (how === 'same-address')
			console.log(`Back changed neither the document nor the address (${from}): another entry of it, or the app undid it`);
		checkpoint();
	}

	async backKey(): Promise<void> {
		await this.#e.keyevent(BACK);
		checkpoint();
	}

	async forward(): Promise<void> {
		const page = this.#d.channel();
		if (page instanceof WebDriverChannel) {
			await this.#d.web((b) => b.forward());
			await page.ready();
			return;
		}
		const before = await page.document();
		const from = await addressOf(page);
		const movesBefore = (await historyMovesOf(page))?.outside;
		await menu(this.#d.ui, '(?i)^(forward|avanti)$');
		const how = await traversed(page, before, from, 'Forward', { movesBefore });
		if (how === 'same-address')
			console.log(`Forward changed neither the document nor the address (${from}): another entry of it, or the app undid it`);
		checkpoint();
	}

	async reload(): Promise<void> {
		const page = this.#d.channel();
		if (page instanceof WebDriverChannel) {
			await this.#d.web((b) => b.refresh());
			await page.ready();
			return;
		}
		const before = await page.document();
		this.#d.scroll.barStays = false;
		await menu(this.#d.ui, '(?i)^(reload|refresh|ricarica|aggiorna)$').catch(async (error: unknown) => {
			// Folded away over a page that has nothing to scroll without it, the bar has no way back (/services/coffeecapp on
			// android-33-tablet-firefox-2, CI run 53111288408): the page loads itself again, as that button would.
			if (!this.#d.scroll.barStays || isDead(error)) throw error;
			const line = 'the menu was out of reach, its bar folded away over a page with nothing to scroll: loaded again by the page itself';
			console.log(`${this.info.browser}: ${line}`);
			this.#notes.actionNotes.push(line);
			await page.call('loadAgain', [], { timeout: 10_000 }).catch(() => {});
		});
		await page.next(before, 30_000);
		checkpoint();
	}

	/**
	 * The text of one of the browser's own pages, shadow roots included; the tab goes back after.
	 * chrome://policy fills its table after loading, over WebUI messages: the text is read until two
	 * readings a second apart agree (as devices/desktop's readPage does), up to 20 s. One reading 1.5 s
	 * after an eager load found no policy on API 28's slower emulator while chrome://version, which
	 * loads whole, was read (CI run 50965071702).
	 */
	async inspect(url: string): Promise<string> {
		if (!/^(chrome|about):/.test(url)) throw Error(`inspect reads the browser's own pages only, not ${url}`);
		const back = await this.#d.web((b) => b.getUrl());
		try {
			await this.#d.web((b) => b.url(url));
			const end = Date.now() + 20_000;
			let text = '';
			for (;;) {
				await this.#d.sleep(1000);
				const now = await this.#d.web((b) => b.execute(BROWSER_PAGE_TEXT) as Promise<string>);
				if ((now && now === text) || Date.now() > end) return now;
				text = now;
			}
		} finally {
			await this.#d.web((b) => b.url(back)).catch(() => {});
		}
	}
}
