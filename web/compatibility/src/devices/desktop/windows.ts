// A desktop browser's windows besides the page's: those its device owns (installed app windows, tabs
// the page opened), found by what is new against the windows before an action, and every other one,
// which is a popup to name and close. Handles that are the browser's own interface are no windows.
import { setTimeout as delay } from 'node:timers/promises';
import { pickOpened, type NewTab } from '../opened.ts';
import { firstLine } from '../../errors.ts';
import { isDead } from './errors.ts';
import { checkpoint } from '../../core/lease.ts';
import { untilSeen } from '../../core/wait.ts';
import { PLACE } from './scripts.ts';

type Session = WebdriverIO.Browser;

/** What the windows need of the page's own device. */
interface PageWindow {
	readonly handle: string;
	live(): Session;
	/** The session, with the page's window the current one. */
	on(): Promise<Session>;
	/** Makes a window the session's current one. */
	select(handle: string): Promise<void>;
	/** Makes the page's window the current one again, after the current one closed. */
	home(): Promise<void>;
	/** Declines the dialog over the page, if one is open; returns its text. */
	dismissDialog(): Promise<string | undefined>;
	/**
	 * Which of these handles are the browser's own interface rather than windows: chromedriver lists
	 * every DevTools page target among the windows, and Opera's address bar dropdown and its preloaded
	 * start page are such targets, there all along, as is the footer of Chrome 141's new tab page. Not
	 * ours to close: closing the dropdown takes chromedriver 20 s and leaves it there, and the others
	 * come back under a new handle (three times a scenario in Opera 142; a minute each in Chrome 141).
	 */
	surfaces(handles: string[]): Promise<Set<string>>;
}

/** A window the device owns beside its page, or a browser of its own an installed app got. */
interface OwnedWindow {
	readonly handle: string;
	/** Whether it is a window of the page's browser, rather than a browser of its own. */
	readonly isWindowOfOwner: boolean;
	close(): Promise<void>;
}

/** Asks DevTools for the window a target's tab is in: refused with "Browser window not found" where it is in none. */
type AskWindow = (targetId: string) => Promise<unknown>;

/**
 * Opera's Speed Dial, kept loaded once its tab is closed (firstTab.ts), and the start page it preloads:
 * the only pages of a browser's own that go by name. They are in no tab strip either, but Opera 142
 * still tells a window for them, and loads them again under a new handle each time they are closed,
 * which took a minute per scenario (CI run 51937616590).
 */
const KEPT_BY_OPERA = /^chrome:\/\/startpage(?:shared)?\//;

/**
 * Which of a Chromium's DevTools targets are in no window's tab strip: the browser's own interface,
 * whatever its address.
 */
export class TabStrips {
	readonly #inOne = new Set<string>();
	readonly #named = new Set<string>();

	/**
	 * The ids of those in none. `asking` opens a connection for the questions, only when there are any,
	 * `through` the device's own page where it is listed: another can be a popup just closing.
	 * A target found in one is not asked about again; the others are, as a tab that is only just
	 * opening may not be in its window yet.
	 */
	async without(
		targets: { id: string; type: string; url: string }[],
		pageId: string,
		asking: Asking
	): Promise<Set<string>> {
		const own = new Set(targets.filter((t) => t.type === 'other' || KEPT_BY_OPERA.test(t.url)).map((t) => t.id));
		const through = targets.some((t) => t.id === pageId) ? pageId : targets[0]?.id;
		for (const id of await this.#ask(targets.filter((t) => !own.has(t.id)), through, asking)) own.add(id);
		return own;
	}

	/**
	 * The ids of those in a window's tab strip, by that question alone: at start, before the page has
	 * a tab, the one to give it (`tabAtStart`). Opera's Speed Dial counts here while its tab is open.
	 */
	async inOne(targets: { id: string; type: string; url: string }[], asking: Asking): Promise<Set<string>> {
		const pages = targets.filter((t) => t.type !== 'other');
		await this.#ask(pages, pages[0]?.id, asking);
		return new Set(pages.filter((t) => this.#inOne.has(t.id)).map((t) => t.id));
	}

	/** Asks about those not known to be in a window yet; returns the ids of those in none. */
	async #ask(targets: { id: string; url: string }[], through: string | undefined, asking: Asking): Promise<Set<string>> {
		const none = new Set<string>();
		const unknown = targets.filter((t) => !this.#inOne.has(t.id));
		if (!unknown.length || through === undefined) return none;
		await asking(through, async (ask) => {
			for (const { id, url } of unknown) {
				try {
					await ask(id);
					this.#inOne.add(id);
				} catch (error) {
					// Any other answer (it closed meanwhile, or none came) does not make it the browser's own.
					if (!/browser window not found/i.test(firstLine(error))) continue;
					none.add(id);
					if (!this.#named.has(id)) console.log(`In no tab strip, so the browser's own and no window: ${url}`);
					this.#named.add(id);
				}
			}
		});
		return none;
	}
}

/** Opens a connection through one target for questions about others' windows (TabStrips). */
type Asking = (through: string, work: (ask: AskWindow) => Promise<void>) => Promise<void>;

/** A window of the browser at start, and whether DevTools tells a tab strip for it. */
export interface StartWindow {
	readonly handle: string;
	readonly url: string;
	readonly inStrip: boolean;
}

/**
 * The window the page takes at start: the driver's first, unless that one is in no tab strip, then
 * one that is. chromedriver gives as its first window whichever page target it finds first, and that
 * can be the footer of Chrome 140 to 142's new tab page, a page of the browser's own. Given the page,
 * the footer went on about:blank, and the windows closed as others at start were the only tab, which
 * ended the browser ("invalid session id": chrome-141 in CI run 51976516744 after 424 scenarios and
 * again at its restart; chrome-140 and chrome-142 at their first start in CI run 51320866412). A tab
 * only just opening is waited for, `ms` at most.
 */
export async function tabAtStart(
	first: string,
	look: () => Promise<StartWindow[]>,
	ms = 10_000,
	step = 250
): Promise<string> {
	let shown: StartWindow[] = [];
	let failed = '';
	for (const until = Date.now() + ms; ; await delay(step)) {
		// A look that fails (a target gone between the list and the question) is tried again in the time left.
		try {
			shown = await look();
			failed = '';
		} catch (error) {
			failed = firstLine(error);
		}
		const tabs = shown.filter((w) => w.inStrip);
		if (!failed && tabs.some((w) => w.handle === first)) return first;
		if (!failed && tabs.length) return tabs[0].handle;
		if (Date.now() >= until) break;
	}
	const urls = shown.map((w) => w.url || '(no address yet)');
	throw Error(`The browser showed no tab in a window's tab strip in ${ms / 1000} s, only ${urls.join(', ') || 'no window'}${failed ? `; the last look failed: ${failed}` : ''}`);
}

/** The windows of one browser, as its page's device sees them. */
export class BrowserWindows<W extends OwnedWindow> {
	readonly #page: PageWindow;
	/** Windows of this browser the device owns besides the page: app windows and opened tabs. */
	readonly apps: W[] = [];
	/** The browser's windows as they were before the last action that could open one. */
	#known = new Set<string>();
	/** What the browser showed at its starts besides the page, for the next `answer` to name. */
	readonly closedAtStart: string[] = [];

	constructor(page: PageWindow) {
		this.#page = page;
	}

	/** The handles of the windows of this browser the device owns beside its page. */
	appHandles(): Set<string> {
		return new Set(this.apps.filter((a) => a.isWindowOfOwner).map((a) => a.handle));
	}

	/** Notes the browser's windows before an action: a window that comes after it is the one it opened. */
	async snapshot() {
		this.#known = new Set(await this.#handles());
	}

	/** The handles of the browser's windows, without those of its own interface (see `surfaces`). */
	async #handles(): Promise<string[]> {
		const handles = await this.#page.live().getWindowHandles();
		const surfaces = await this.#page.surfaces(handles);
		return handles.filter((h) => !surfaces.has(h));
	}

	/** Every window of this session other than the page's and its app windows, by title and address. */
	async others(): Promise<{ handle: string; name: string }[]> {
		return this.#othersOf(await this.#handles());
	}

	async #othersOf(handles: string[]): Promise<{ handle: string; name: string }[]> {
		const s = this.#page.live();
		const mine = new Set([this.#page.handle, ...this.appHandles()]);
		const found: { handle: string; name: string }[] = [];
		try {
			for (const handle of handles) {
				if (mine.has(handle)) continue;
				await this.#page.select(handle);
				const [title, url] = await Promise.all([
					s.getTitle().catch(() => ''),
					s.getUrl().catch(() => '')
				]);
				found.push({ handle, name: `window "${title}" (${url})` });
			}
		} finally {
			if (found.length) await this.#page.home();
		}
		return found;
	}

	/** Closes every window but the page's and its app windows. At start, their names are kept. */
	async closeOthers(atStart = false) {
		const others = await this.#close();
		if (atStart) this.closedAtStart.push(...others.map((w) => w.name + ', open at start'));
	}

	/** Declines a dialog and closes the other windows; returns what each was. */
	async answer(): Promise<string[]> {
		await this.#page.on();
		const names = this.closedAtStart.splice(0);
		const dialog = await this.#page.dismissDialog();
		if (dialog !== undefined) names.push(`dialog "${dialog}"`);
		names.push(...(await this.#close()).map((w) => w.name));
		return names;
	}

	async #close() {
		const s = this.#page.live();
		const handles = await this.#handles();
		const others = await this.#othersOf(handles);
		// Closing every tab there is would end the browser: the page's own window is in no tab strip.
		if (others.length && others.length === handles.length)
			throw Error(
				`Closing ${others.map((w) => w.name).join(', ')} would close the browser's last tab and end it: the page's window is in no tab strip`
			);
		for (const other of others) {
			await this.#page.select(other.handle);
			await s.closeWindow().catch(() => {});
		}
		if (others.length) await this.#page.home();
		return others;
	}

	/**
	 * The tab the page opened last: the one window there is now that was not there before the last
	 * action (press, key, fill, open) and is not the device's own. Handle order means nothing. It
	 * counts among the known windows from now on. Several new ones are told apart by `expect`, the
	 * path the step expects the tab at.
	 */
	async opened(expect?: RegExp): Promise<string> {
		const mine = new Set([this.#page.handle, ...this.appHandles()]);
		let chosen: NewTab | undefined;
		let fresh: string[] = [];
		for (let i = 0; i < 40 && !chosen; i++) {
			checkpoint();
			fresh = (await this.#handles()).filter((h) => !this.#known.has(h) && !mine.has(h));
			chosen =
				fresh.length > 1
					? pickOpened(await this.#addresses(fresh), expect)
					: fresh.length
						? { id: fresh[0] }
						: undefined;
			if (!chosen) await delay(250);
		}
		if (!chosen)
			throw Error(
				fresh.length
					? `The page opened ${fresh.length} tabs that never got an address`
					: 'The page opened no tab'
			);
		this.#known.add(chosen.id);
		return chosen.id;
	}

	/** The windows with their addresses; the page's own is the current one again after. */
	async #addresses(handles: string[]): Promise<NewTab[]> {
		const s = this.#page.live();
		const found: NewTab[] = [];
		try {
			for (const id of handles) {
				await this.#page.select(id);
				found.push({ id, url: await s.getUrl().catch(() => undefined) });
			}
		} finally {
			await this.#page.home();
		}
		return found;
	}

	/** The window `open` makes the browser show, or nothing if none came; `open` false: none asked for. */
	async added(open: () => boolean | Promise<boolean>): Promise<string | undefined> {
		const before = new Set(await this.#handles());
		if (!(await open())) return undefined;
		for (let i = 0; i < 60; i++) {
			checkpoint();
			await delay(250);
			const added = (await this.#handles()).find((h) => !before.has(h));
			if (added) return added;
		}
		return undefined;
	}

	async closeApps() {
		for (const app of this.apps.splice(0)) await app.close().catch(() => {});
	}
}

/**
 * Waits until a window's document is interactive. A new tab shows about:blank first, before the
 * address it was opened at: that one counts only if it stays.
 */
export async function untilInteractive(on: () => Promise<Session>, ms = 30_000) {
	const until = Date.now() + ms;
	for (;;) {
		checkpoint();
		const [state, href] = (await (await on()).executeScript(PLACE, []).catch((error: unknown) => {
			if (isDead(error)) throw error;
			return ['loading', ''];
		})) as [string, string];
		if (state !== 'loading' && href !== 'about:blank') return;
		if (Date.now() > until) {
			if (state !== 'loading') return;
			throw Error(`The opened tab's document did not become interactive in ${ms} ms`);
		}
		await delay(100);
	}
}

/**
 * Waits until the document the driver has just opened is interactive. chromedriver promises that
 * (`eager`), but when the page's change reaches it together with the answer to its own
 * `Page.navigate` it returns at once, the document still loading (Chrome 141, CI run 52091081027: a
 * page whose first script waited behind the last page's requests had no `window.__ci` yet). An open
 * dialog ends the wait: the next call names it.
 */
export async function untilOpened(s: Session, url: string, ms = 60_000) {
	let last: unknown;
	await untilSeen(
		async () => {
			checkpoint();
			const [state] = (await s.executeScript(PLACE, []).catch((error: unknown) => {
				if (isDead(error)) throw error;
				last = error;
				return [/unexpected alert open/i.test(String(error)) ? 'dialog' : 'loading'];
			})) as string[];
			return state !== 'loading' || undefined;
		},
		{
			limit: ms,
			every: 50,
			late: () => Error(`The page opened at ${url} did not become interactive in ${ms} ms${last ? ` (last error: ${firstLine(last)})` : ''}`, { cause: last })
		}
	);
}
