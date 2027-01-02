// The two ways the device reaches the page's bundle (`window.__ci`): a WebDriver session
// (chromedriver through Appium's web context, or geckodriver), or the in-page probe over the site's
// WebSocket for browsers whose driver is not proven yet. Either way a page function is called by
// name, with JSON arguments; no function source is ever sent.
import { setTimeout as delay } from 'node:timers/promises';
import { untilSeen } from '../../core/wait.ts';
import { messageOf } from '../../errors.ts';
import type { PageApi } from '../../page/index.ts';
import { ProbeError, type Probe } from '../../site/contract.ts';
import { Timeout } from '../../time.ts';
import { Abandoned, DeviceDied, type CallOptions } from '../device.ts';
import { driverGone } from '../driverErrors.ts';

export const DEFAULT_TIMEOUT = 30_000;

/**
 * The Android drivers' own words, beyond the shared core, for a browser or driver that is gone, not a
 * page that said no.
 */
const DEAD = [
	/session (?:is )?(?:deleted|either terminated)|chrome not reachable|disconnected:|cannot connect to (?:chrome|renderer)|instrumentation process is not running|uiautomator2 server|not reachable|Tried to run command without establishing a connection|Failed to decode response from marionette|Process unexpectedly closed/i
];

/** Errors that mean the document went away during the call (a navigation), so the next may answer. */
const UNLOADED =
	/__ci is not ready|Execution context was destroyed|Inspected target navigated or closed|target frame detached|cannot determine loading status|document unloaded|Document was unloaded|navigated|no such execution context|Cannot find context with specified id|unexpected alert open|JavaScript execution context|frame was detached|Node with given id does not belong to the document/i;

export function isDead(error: unknown): boolean {
	return error instanceof DeviceDied || driverGone(error, DEAD) || CONTEXT_GONE.test(messageOf(error));
}

/** Appium lists no web context for the browser any more: its DevTools socket closed with it. */
const CONTEXT_GONE = /No such context found/i;
/** Whether Appium lists no page for the browser (contextBack.ts waits for it). */
export const contextGone = (error: unknown): boolean => CONTEXT_GONE.test(messageOf(error));
/** The tab a command was for is gone (chromedriver's words, and its cause on Android). */
const TAB_GONE = /no such window|target window already closed|web view not found/i;

/**
 * Why a WebDriver error means the device's page is gone, or nothing when it does not. The web
 * context gone means the browser closed its last tab or stopped; the device's own tab gone means
 * its page is (`ownTab`); a tab the scenario opened that closed is the scenario's business. Both
 * were left for live in CI run 51154186076, so the reset after them failed in every later
 * scenario (Escape on Android 9's Chrome 138; on Android 14, BACK pressed for a keyboard it did not reach).
 */
export function pageGone(error: unknown, ownTab: boolean): string | undefined {
	const words = messageOf(error);
	if (CONTEXT_GONE.test(words)) return `Appium lists no web context for the browser any more: it closed its tab or stopped (${firstWords(words)})`;
	if (ownTab && TAB_GONE.test(words)) return `The browser's own tab is gone (${firstWords(words)})`;
	return undefined;
}

const firstWords = (text: string) => text.split('\n')[0].slice(0, 200);

/**
 * What the driver does with the tabs listed after the browser may have built its tab again (Chrome
 * 138 on Android 9, as the system's font size changes): keep its tab when it is still there; wait
 * while none is listed, as for a moment none is; follow the one tab there then; and with more than
 * one, give up, for which is the page's cannot be told. `rebuilds`: the change builds the view again
 * for certain (the WebView app's activity, for dark mode or the font size), so the old one still
 * listed is waited out, never kept: read at once, it is there, and goes a moment later.
 */
export function afterRebuild(
	before: string,
	listed: readonly string[],
	rebuilds = false
): 'keep' | 'wait' | { follow: string } | { lost: number } {
	if (listed.includes(before)) return rebuilds ? 'wait' : 'keep';
	if (listed.length === 0) return 'wait';
	if (listed.length === 1) return { follow: listed[0]! };
	return { lost: listed.length };
}

export function isUnloaded(error: unknown): boolean {
	return UNLOADED.test(messageOf(error));
}

/** Turns a driver's error into DeviceDied when the browser or driver is gone. */
export function classify(error: unknown, what: string): Error {
	if (error instanceof DeviceDied) return error;
	if (isDead(error)) return new DeviceDied(`${what}: ${messageOf(error)}`, { cause: error });
	return error instanceof Error ? error : Error(String(error));
}

export interface PageChannel {
	readonly kind: 'webdriver' | 'probe';
	call(name: keyof PageApi, args: unknown[], options?: CallOptions): Promise<unknown>;
	/** A token that changes with each new document. */
	document(): Promise<string>;
	/** Resolves once a document other than `after` answers. */
	next(after: string, timeout?: number): Promise<void>;
	alive(): Promise<boolean>;
}

// Fixed scripts: they call the bundle by name, or read the document's identity. Nothing else is sent.
const CALL =
	'var c = window.__ci; var n = arguments[0];' +
	' if (!c || typeof c[n] !== "function") throw new Error("__ci is not ready");' +
	' return c[n].apply(c, arguments[1]);';
const IDENTITY = 'return performance.timeOrigin + " " + location.href + " " + (window.__ci ? "ready" : "loading");';

/**
 * Runs WebDriver commands in the session's web context. The device serialises them with context
 * switches, and gives up on (and frees the queue from) work still running after `limit` ms, which
 * means the driver is wedged: DeviceDied.
 */
type InWeb = <T>(work: (browser: WebdriverIO.Browser) => Promise<T>, limit?: number) => Promise<T>;

/** Beyond the browser's own script timeout, how long the driver may take to say it passed. */
const GRACE = 20_000;

export class WebDriverChannel implements PageChannel {
	readonly kind = 'webdriver';

	readonly web: InWeb;

	constructor(web: InWeb) {
		this.web = web;
	}

	async call(name: keyof PageApi, args: unknown[], options: CallOptions = {}): Promise<unknown> {
		const timeout = options.timeout ?? DEFAULT_TIMEOUT;
		const end = Date.now() + timeout;
		for (;;) {
			const left = Math.max(1000, end - Date.now());
			try {
				// The browser ends the script itself when its time is up, so no command outlives the call.
				return await this.web(async (b) => {
					await b.setTimeouts(undefined, undefined, left);
					return b.execute(CALL, name, args);
				}, left + GRACE);
			} catch (error) {
				// Its words are not the driver's: a scenario that timed out is no page that did not answer.
				if (error instanceof Abandoned) throw error;
				const failure = classify(error, `Calling ${String(name)}`);
				if (failure instanceof DeviceDied) throw failure;
				if (/script timeout|timed out/i.test(failure.message))
					throw Error(`The page's ${String(name)} did not answer within ${timeout} ms`, { cause: error });
				if (!isUnloaded(error)) throw failure;
				if (!options.again) throw Error(`The document unloaded during ${String(name)}: ${failure.message}`, { cause: error });
				if (Date.now() > end) throw Error(`No document answered ${String(name)} within ${timeout} ms: ${failure.message}`);
				await delay(200);
			}
		}
	}

	async document(): Promise<string> {
		try {
			return await this.web((b) => b.execute(IDENTITY) as Promise<string>, 15_000);
		} catch (error) {
			const failure = classify(error, 'Reading the document');
			if (failure instanceof DeviceDied) throw failure;
			return 'unknown';
		}
	}

	async next(after: string, timeout = 45_000): Promise<void> {
		let now = '';
		await untilSeen(
			async () => {
				now = await this.document();
				return (now !== 'unknown' && now.split(' ')[0] !== after.split(' ')[0] && now.endsWith(' ready')) || undefined;
			},
			{ limit: timeout, every: 250, late: () => Error(`No new document within ${timeout} ms (still ${now})`) }
		);
	}

	/** Waits until the document has the bundle, after a navigation the driver started. */
	async ready(timeout = 45_000): Promise<void> {
		let now = '';
		await untilSeen(
			async () => {
				now = await this.document();
				return now.endsWith(' ready') || undefined;
			},
			{ limit: timeout, every: 250, late: () => Error(`The page did not become interactive within ${timeout} ms (${now})`) }
		);
	}

	async alive(): Promise<boolean> {
		try {
			await this.web((b) => b.execute('return 1'), 15_000);
			return true;
		} catch (error) {
			// A page between documents is alive; a dead session, one that does not answer, or the
			// device's own tab gone (alive is asked of the device itself, never of a tab it opened) is not.
			return !isDead(error) && !(error instanceof Timeout) && !pageGone(error, true);
		}
	}
}

/**
 * The documents bound to devices of one browser: a document is one device's, and a new document
 * nobody holds is either the next one in a device's own tab, or a tab the page opened.
 */
export class Claims {
	readonly #held = new Set<string>();
	has(doc: string) {
		return this.#held.has(doc);
	}
	take(doc: string) {
		this.#held.add(doc);
	}
	release(doc: string) {
		this.#held.delete(doc);
	}
	/** Lets every document go but one (between scenarios, when the opened tabs are closed). */
	keepOnly(doc: string | undefined) {
		for (const held of [...this.#held]) if (held !== doc) this.#held.delete(held);
	}
}

/**
 * The probe, bound to one document: every call names it (`doc`). When the document leaves (its tab
 * navigates), the channel moves to the document that appeared after it that no other device holds:
 * the next document in the same tab. A tab the page opened gets a channel of its own (`opened`).
 */
export class ProbeChannel implements PageChannel {
	readonly kind = 'probe';

	readonly probe: Probe;
	/** Whether the browser's process still runs: a silent probe may mean it died. */
	readonly running: () => Promise<boolean>;
	readonly claims: Claims;
	#doc?: string;
	/** When the bound document was last seen live: its successor connected after that. */
	#seen = 0;

	constructor(probe: Probe, running: () => Promise<boolean>, claims: Claims, doc?: string) {
		this.probe = probe;
		this.running = running;
		this.claims = claims;
		if (doc) this.#bind(doc);
	}

	/** The document this channel is bound to, if any. */
	get doc(): string | undefined {
		return this.#doc;
	}

	#bind(doc: string) {
		if (this.#doc) this.claims.release(this.#doc);
		this.claims.take(doc);
		this.#doc = doc;
		this.#seen = Date.now();
	}

	/** Lets the document go (a closed tab), so a later document is free for others. */
	release() {
		if (this.#doc) this.claims.release(this.#doc);
		this.#doc = undefined;
	}

	/**
	 * The bound document if it is still live; else the one that took its place in its tab: the newest
	 * document no device holds that connected after the bound one was last seen. Undefined when none
	 * has connected yet.
	 */
	resolve(): string | undefined {
		const live = this.probe.documents();
		if (this.#doc && live.some((d) => d.id === this.#doc)) {
			this.#seen = Date.now();
			return this.#doc;
		}
		const next = successor(live, this.claims, this.#doc ? this.#seen : 0);
		if (next) this.#bind(next);
		return next;
	}

	async call(name: keyof PageApi, args: unknown[], options: CallOptions = {}): Promise<unknown> {
		const timeout = options.timeout ?? DEFAULT_TIMEOUT;
		const end = Date.now() + timeout;
		for (;;) {
			// Between calls the tab may have moved on to its next document: that one is asked.
			const doc = this.resolve();
			const generation = this.probe.generation;
			try {
				if (!doc) throw new ProbeError('No document of this tab is connected', 'silent');
				return await this.probe.call(name, args as never, Math.max(1000, end - Date.now()), doc);
			} catch (error) {
				if (!(error instanceof ProbeError)) throw error;
				if (error.kind === 'timeout') throw Error(`The page's ${String(name)} did not answer within ${timeout} ms`);
				if (error.kind === 'unloaded' && !options.again)
					throw Error(`The document unloaded during ${String(name)}`, { cause: error });
				if (Date.now() > end || !(await this.running()))
					throw (await this.running())
						? Error(`No document of this tab answered ${String(name)} within ${timeout} ms (${error.kind})`)
						: new DeviceDied(`The browser stopped running during ${String(name)}`);
				await this.probe.next(generation, Math.min(2000, Math.max(250, end - Date.now()))).catch(() => {});
			}
		}
	}

	async document(): Promise<string> {
		return this.resolve() ?? 'none';
	}

	/**
	 * What the probe sees, for an error: each live document by its id's start, address and age, the
	 * one this channel is bound to and those other devices hold marked.
	 */
	describe(): string {
		const now = Date.now();
		const docs = this.probe.documents().map((d) => {
			const mark = d.id === this.#doc ? ' (this tab)' : this.claims.has(d.id) ? ' (held)' : '';
			return `${d.id.slice(0, 6)} ${new URL(d.url).pathname} ${Math.round((now - d.connectedAt) / 1000)} s${mark}`;
		});
		const bound = this.#doc && !docs.some((d) => d.endsWith('(this tab)')) ? `; bound to ${this.#doc.slice(0, 6)}, gone` : '';
		return `live documents: ${docs.length ? docs.join(', ') : 'none'}${bound}`;
	}

	/** Resolves once this tab shows a document other than `after`. */
	async next(after: string, timeout = 45_000): Promise<void> {
		const end = Date.now() + timeout;
		for (;;) {
			const now = this.resolve();
			if (now && now !== after) return;
			if (Date.now() > end) throw Error(`No new document in this tab within ${timeout} ms (${this.describe()})`);
			await this.probe.next(this.probe.generation, Math.min(1000, Math.max(100, end - Date.now()))).catch(() => {});
		}
	}

	async alive(): Promise<boolean> {
		if (!(await this.running())) return false;
		try {
			await this.call('url', [], { again: true, timeout: 20_000 });
			return true;
		} catch {
			return false;
		}
	}
}

/**
 * The document that took a left one's place in its tab: the newest one no device holds that
 * connected after `since` (when the left one was last seen live).
 */
export function successor(live: { id: string; connectedAt: number }[], claims: Claims, since: number): string | undefined {
	return live.filter((d) => !claims.has(d.id) && d.connectedAt >= since - 1000).at(-1)?.id;
}

/**
 * The document of a tab an action opened: the one that connected after the action that no device
 * holds. Undefined while there is none; throws when two did.
 */
export function openedDocument(live: { id: string; connectedAt: number }[], claims: Claims, since: number): string | undefined {
	const fresh = live.filter((d) => !claims.has(d.id) && d.connectedAt >= since - 1000);
	if (fresh.length > 1) throw Error(`${fresh.length} new documents appeared, not one: ${fresh.map((d) => d.id).join(', ')}`);
	return fresh[0]?.id;
}

/** The page's history moves (page `historyMoves`), or undefined where it cannot be asked. */
export function historyMovesOf(page: PageChannel): Promise<{ outside: number; own: number } | undefined> {
	return page.call('historyMoves', [], { again: true, timeout: 5000 }).then(
		(moves) => moves as { outside: number; own: number },
		(error: unknown) => {
			if (isDead(error)) throw error;
			return undefined;
		}
	);
}

/** The page's address now, or undefined when no document answers; a dead browser throws. */
export function addressOf(page: PageChannel): Promise<string | undefined> {
	return page.call('url', [], { again: true, timeout: 5000 }).then(
		(url) => String(url),
		(error: unknown) => {
			if (isDead(error)) throw error;
			return undefined;
		}
	);
}

/**
 * Waits for Back or Forward to reach its entry, as a person's Back does: a new document, or the same
 * document at another address (an app that routes on its own, SvelteKit here, keeps one document
 * across its own history entries: the onboarding's steps, the calendar's views; waiting for a new
 * document there failed every such Back on Chrome, the WebView and Firefox). Desktop and iOS mean
 * the same. A same-document move counts once it has settled: the same address `settle` ms apart and
 * no new document meanwhile (a route that redirects, or a page that is replaced, is waited out).
 * Whether it reached the right entry is for the step after it, which checks the address it wants.
 * An entry of the same address (the app put one in place of another, as a sign-out does) changes
 * neither: then only a popstate from outside the page tells it (page `historyMoves`, counted before
 * the key as `movesBefore`; the app's own history.back is not counted), and it counts once the page has
 * held still `settle` ms. That one is given back as `same-address`, to be said: another entry of the same
 * address, or a Back the app undid itself (a guard that cancels the navigation goes back with its own
 * history.go), or a dialog it closed; the step after it checks what it wants.
 */
export async function traversed(
	page: PageChannel,
	before: string,
	from: string | undefined,
	what: string,
	{ timeout = 30_000, settle = 500, movesBefore }: { timeout?: number; settle?: number; movesBefore?: number } = {}
): Promise<'moved' | 'same-address'> {
	const end = Date.now() + timeout;
	const moved = async (ms: number) =>
		page.next(before, ms).then(
			() => true,
			(error: unknown) => {
				if (isDead(error)) throw error;
				return false;
			}
		);
	const outside = async () => {
		if (movesBefore === undefined) return false;
		const moves = await historyMovesOf(page);
		return moves !== undefined && moves.outside > movesBefore;
	};
	let seen: string | undefined;
	for (;;) {
		if (await moved(Math.min(1000, Math.max(100, end - Date.now())))) return 'moved';
		const now = await addressOf(page);
		if (now !== undefined && from !== undefined && now !== from) {
			// Moved within the document: once more after `settle`, still there and no new document.
			if (now === seen) return 'moved';
			seen = now;
			if (await moved(settle)) return 'moved';
			const again = await addressOf(page);
			if (again === now) return 'moved';
			seen = again;
		} else if (now !== undefined && now === from && (await outside())) {
			// Another entry of the same address: counted once the page holds still there.
			if (await moved(settle)) return 'moved';
			if ((await addressOf(page)) === from) return 'same-address';
		}
		if (Date.now() > end)
			throw Error(`${what}: no new document and no new address in this tab within ${timeout} ms (still at ${now ?? 'an address no document says'})`);
	}
}
