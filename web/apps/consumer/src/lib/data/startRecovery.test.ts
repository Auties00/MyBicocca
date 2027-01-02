/*
 * The app's recovery from code that did not arrive, as a state machine over whole page loads: the
 * guard in app.html (run as written, in a context of its own per document) and preloadRecovery.ts
 * (a fresh module per document), with what SvelteKit does in between. For every combination of
 * what fails, how, storage, the network and a deploy, the loads of one tab are bounded and the
 * page ends in the state a student can act on.
 */
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';

const APP_HTML = readFileSync(new URL('../../app.html', import.meta.url), 'utf8');
/** The root layout, whose call of startWhenShown this model plays as `layout`. */
const ROOT_LAYOUT = readFileSync(new URL('../../routes/+layout.svelte', import.meta.url), 'utf8');
/** The head's script of the leaving, the guard of the start, and the rest it holds. */
const HEAD_SCRIPT = [...APP_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)]
	.map((m) => m[1]!)
	.find((script) => script.includes('unhandledrejection'))!;

/** `init`: a polyfill the hooks import before SvelteKit draws anything (hooks.client.ts). */
type Failing = 'start' | 'init' | 'layout' | 'route' | 'dynamic';
type Mode = 'permanent' | 'once' | 'after 31 s';
type Network = 'online' | 'offline' | 'offline, then online';
type Deploy = 'none' | 'once' | 'every check';

interface Case {
	failing: Failing;
	mode: Mode;
	storage: 'working' | 'blocked';
	network: Network;
	/** A new version: none, deployed once after the first load, or reported at every check. */
	deploy: Deploy;
	/** What fails at each load, where it is not `failing` as `mode` says. */
	plan?: (load: number) => Failing | undefined;
}

/** What the student sees at the end. */
type End = 'started' | 'message' | 'error page' | 'blank';

/** As many steps as the longest chain of answers here takes, and more: a browser runs them all. */
const settle = async () => {
	for (let i = 0; i < 40; i++) await Promise.resolve();
};

/** A clock and the timers of one document, run in order. */
class Clock {
	now = 1_800_000_000_000;
	#queue: { at: number; run: () => void }[] = [];
	at(ms: number, run: () => void) {
		const timer = { at: this.now + Math.max(0, ms), run };
		this.#queue.push(timer);
		this.#queue.sort((a, b) => a.at - b.at);
		return timer;
	}
	cancel(timer: unknown) {
		this.#queue = this.#queue.filter((queued) => queued !== timer);
	}
	clear() {
		this.#queue = [];
	}
	/** Runs the timers until none is left, `stop` says so or `ms` have gone by, promises settled between them. */
	async drain(stop: () => boolean, ms = Infinity) {
		const end = this.now + ms;
		await settle();
		while (this.#queue.length && !stop() && this.#queue[0]!.at <= end) {
			const next = this.#queue.shift()!;
			this.now = Math.max(this.now, next.at);
			next.run();
			await settle();
		}
		if (ms !== Infinity) this.now = Math.max(this.now, end);
	}
}

function memoryStorage() {
	const map = new Map<string, string>();
	return {
		getItem: (key: string) => map.get(key) ?? null,
		setItem: (key: string, value: string) => void map.set(key, String(value)),
		removeItem: (key: string) => void map.delete(key)
	};
}

const blockedStorage = () => {
	const denied = () => {
		throw new DOMException('denied', 'SecurityError');
	};
	return { getItem: denied, setItem: denied, removeItem: denied };
};

/** One tab: what outlives a reload (sessionStorage, the history entry) and how often it loaded. */
async function runTab(
	c: Case,
	/** A layout that counts the error page as a start (the hole of round 3): for the ceiling alone. */
	startsOnErrorPage = false,
	/** Reloads the app already made by itself in this tab, by time: in storage and the history entry. */
	earlier: number[] = []
): Promise<{ loads: number; end: End; times: number[]; started: boolean }> {
	const clock = new Clock();
	const storage = memoryStorage();
	const entry = {
		state: (earlier.length ? { mybicoccaAutoReloads: earlier } : null) as unknown,
		replaceState(state: unknown) {
			this.state = JSON.parse(JSON.stringify(state));
		}
	};
	if (earlier.length) storage.setItem('mybicocca:auto-reloads', JSON.stringify(earlier));
	const server = { version: 1 };
	let online = c.network === 'online';
	const times: number[] = [];
	let end: End = 'message';

	for (let load = 1; load <= 40; load++) {
		times.push(clock.now);
		const version = server.version;
		let reloaded = false;
		let shown = false;
		let errorPage = false;
		const failed = { hidden: true };
		const listeners: [string, (event: unknown) => void][] = [];
		const win: Record<string, unknown> = {};
		Object.assign(win, {
			addEventListener: (type: string, run: (event: unknown) => void) =>
				listeners.push([type, run]),
			document: {
				addEventListener(type: string) {
					if (type !== 'load') throw new Error(`${type} is not played`);
				},
				getElementById: (id: string) => (id === 'start-failed' ? failed : null),
				querySelector: () => null,
				querySelectorAll: () => [],
				documentElement: { dataset: {} },
				createElement: () => ({}),
				head: { appendChild() {} },
				body: {
					get innerText() {
						return !failed.hidden || shown || errorPage ? 'E-Learning' : '';
					}
				}
			},
			history: entry,
			location: { reload: () => (reloaded = true) },
			// The guard's own question to the server, answered as `ask` below answers the app's.
			fetch: async () => {
				if (!online) throw new TypeError('Failed to fetch');
				return { status: c.mode === 'once' ? 200 : 404 };
			},
			navigator: {
				get onLine() {
					return online;
				},
				userAgent: ''
			},
			Date: { now: () => clock.now },
			setTimeout: (run: () => void, ms: number) => clock.at(ms, run),
			clearTimeout: (timer: unknown) => clock.cancel(timer),
			screen: { width: 390, height: 844 },
			localStorage: memoryStorage(),
			JSON,
			Error
		});
		Object.defineProperty(win, 'sessionStorage', {
			get: () => {
				if (c.storage === 'blocked') throw new DOMException('denied', 'SecurityError');
				return storage;
			}
		});
		win.window = win;
		createContext(win);
		runInContext(HEAD_SCRIPT, win);
		const dispatch = (type: string, event: unknown) => {
			for (const [name, run] of listeners) if (name === type) run(event);
		};

		// The app's own module, fresh for this document, with this document's globals.
		vi.resetModules();
		vi.stubGlobal('window', win);
		vi.stubGlobal('history', entry);
		vi.stubGlobal('navigator', win.navigator);
		const recovery = await import('./preloadRecovery.ts');
		const tabStorage = c.storage === 'blocked' ? blockedStorage() : storage;
		const options = {
			storage: tabStorage,
			history: entry,
			isOnline: () => online,
			reload: () => (reloaded = true),
			now: () => clock.now,
			// The server asked before a start reloads (askServer): a file cut once is there, one that
			// fails at every start is gone; offline, no answer.
			ask: async (): Promise<'gone' | 'there' | 'unreachable'> =>
				!online ? 'unreachable' : c.mode === 'once' ? 'there' : 'gone',
			leaving: {
				leaving: () => ({ since: 0, gone: false }),
				later: (run: () => void, ms: number) => clock.at(ms, run),
				staying: () => undefined
			}
		};
		const target = new EventTarget();
		const stop = () => reloaded;

		const fails = c.mode === 'permanent' || c.mode === 'after 31 s' ? true : /* once */ load === 1;
		const failing = c.plan ? c.plan(load) : fails ? c.failing : undefined;
		// The files of a level fail together, and whichever fails first is named: one of three.
		const nth = load % 3;
		const delay = c.mode === 'after 31 s' ? 31_000 : 100;
		const missing = (file: string) =>
			new TypeError(`Failed to fetch dynamically imported module: http://h/_app/immutable/${file}`);
		const preloadError = (file: string) =>
			target.dispatchEvent(
				Object.assign(new Event('vite:preloadError'), { payload: missing(file) })
			);
		/** routes/+layout.svelte's own call, as the page shown changes. */
		const layout = (error: unknown) =>
			recovery.startWhenShown(
				error,
				(run, ms) => clock.at(ms, run),
				() => undefined
			);
		/** SvelteKit's page, shown. */
		const showPage = () => {
			shown = true;
			layout(undefined);
		};
		/** The error page, drawn inside the root layout, and its own call to reload. */
		const showError = (file: string) => {
			errorPage = true;
			// The round-3 hole, for the ceiling alone: the error page counted as a start at once.
			if (startsOnErrorPage) recovery.markStarted();
			else layout(new Error('500'));
			recovery.reloadIfStarting({ ...options, code: `http://h/_app/immutable/${file}` });
		};

		if (failing === 'start') {
			clock.at(delay, () =>
				dispatch('unhandledrejection', {
					reason: missing(`entry/start-${nth}.js`),
					preventDefault() {}
				})
			);
		} else {
			// The start ran: the hooks install the recovery (hooks.client.ts), and SvelteKit writes its
			// own state over the history entry's (what Edge did with storage blocked, round 4).
			clock.at(50, () =>
				recovery.installPreloadRecovery({
					...options,
					target,
					isStale: async () => c.deploy === 'every check' || server.version !== version
				})
			);
			if (failing !== 'init')
				clock.at(60, () => (entry.state = { 'sveltekit:metadata': { historyIndex: load } }));
			if (failing === 'init') {
				// Nothing is drawn, and nobody but the page's guard is told of it besides Vite's event.
				const file = `chunks/polyfill-${nth}.js`;
				clock.at(delay, () => {
					preloadError(file);
					dispatch('unhandledrejection', { reason: missing(file), preventDefault() {} });
				});
			} else if (failing === 'layout' || failing === 'route') {
				const file = failing === 'layout' ? `nodes/0-${nth}.js` : `nodes/${7 + nth}.js`;
				clock.at(delay, () => {
					preloadError(file);
					showError(file);
				});
			} else {
				clock.at(80, showPage);
				if (failing === 'dynamic')
					clock.at(c.mode === 'after 31 s' ? 31_000 : 2000, () => preloadError('chunks/lazy.js'));
			}
		}
		if (c.deploy === 'once' && load === 1) clock.at(delay + 10, () => (server.version = 2));
		if (c.network === 'offline, then online')
			clock.at(60_000, () => {
				online = true;
				dispatch('online', {});
			});
		await clock.drain(stop);
		clock.clear();
		vi.unstubAllGlobals();
		if (!reloaded) {
			end = !failed.hidden ? 'message' : errorPage ? 'error page' : shown ? 'started' : 'blank';
			return { loads: load, end, times, started: win.__mybicoccaStarted === true };
		}
		// A reload: the next document, a moment later.
		clock.now += 300;
	}
	return { loads: 41, end, times, started: false };
}

const cases: Case[] = [];
for (const failing of ['start', 'init', 'layout', 'route', 'dynamic'] as const)
	for (const mode of ['permanent', 'once', 'after 31 s'] as const)
		for (const storage of ['working', 'blocked'] as const)
			for (const network of ['online', 'offline', 'offline, then online'] as const)
				for (const deploy of ['none', 'once', 'every check'] as const)
					cases.push({ failing, mode, storage, network, deploy });

const named = (c: Case) =>
	`${c.failing} ${c.mode}, storage ${c.storage}, ${c.network}, new version: ${c.deploy}`;

describe('the recovery of a start whose code did not arrive', () => {
	afterEach(() => vi.unstubAllGlobals());

	it.each(cases.map((c) => [named(c), c] as const))('%s', async (_name, c) => {
		// Two tabs: each keeps its own count, so each is bounded on its own.
		for (const tab of [1, 2]) {
			const { loads, end, times, started } = await runTab(c);
			// An error page is never a start: it would clear the list of the code reloaded for.
			if (end === 'error page' || end === 'message') expect(started).toBe(false);
			// Never more than six reloads by itself in any ten minutes (the loads after the first).
			expect(loads, `tab ${tab}`).toBeLessThanOrEqual(7);
			for (let i = 7; i < times.length; i++)
				expect(times[i] - times[i - 6]).toBeGreaterThanOrEqual(10 * 60_000);
			// Where the student is left: never a blank page.
			expect(end).not.toBe('blank');
			if (c.network === 'offline') expect(loads).toBe(1);
			if (c.failing === 'start' || c.failing === 'init')
				expect(end).toBe(c.mode === 'once' && c.network !== 'offline' ? 'started' : 'message');
			if ((c.failing === 'layout' || c.failing === 'route') && c.mode !== 'once')
				expect(end).toBe('error page');
			if ((c.failing === 'layout' || c.failing === 'route') && c.mode === 'once')
				expect(end).toBe(
					c.storage === 'working' && c.network === 'online' ? 'started' : 'error page'
				);
			if (c.failing === 'dynamic') expect(end).toBe('started');
			// Each start's code reloaded for once, and three files to fail: four loads at most, where
			// nothing counts a failed start as one that succeeded.
			if (c.failing !== 'dynamic') expect(loads).toBeLessThanOrEqual(4);
			// Started, storage blocked: no reload of its own, whatever the server says (round 4).
			if (c.failing === 'dynamic' && c.storage === 'blocked') expect(loads).toBe(1);
		}
	});

	it('stops at six reloads of its own even when every start seems to succeed', async () => {
		// The old hole: the error page drawn inside the layout counted as a start and cleared the list
		// of the code reloaded for. The count of the app's own reloads holds on its own.
		for (const failing of ['layout', 'route'] as const)
			for (const mode of ['permanent', 'after 31 s'] as const) {
				const c: Case = { failing, mode, storage: 'working', network: 'online', deploy: 'none' };
				const { loads, end } = await runTab(c, true);
				expect(loads).toBe(7);
				expect(end).toBe('error page');
			}
	});

	it('shares the ceiling between every path that reloads by itself', async () => {
		// Five loads that start, each reloaded 31 s in for a version the server calls newer
		// (preloadRecovery.ts), then starts whose own code never arrives (app.html's guard): one more
		// reload, not six more, as the five count.
		const c: Case = {
			failing: 'dynamic',
			mode: 'after 31 s',
			storage: 'working',
			network: 'online',
			deploy: 'every check',
			plan: (load) => (load <= 5 ? 'dynamic' : 'start')
		};
		const { loads, end } = await runTab(c);
		expect(loads).toBe(7);
		expect(end).toBe('message');
	});

	it("keeps app.html's guard to the ceiling the others counted, storage working or blocked", async () => {
		for (const storage of ['working', 'blocked'] as const) {
			const recent = Array.from({ length: 6 }, (_, i) => 1_800_000_000_000 - 60_000 + i * 1000);
			const c: Case = {
				failing: 'start',
				mode: 'permanent',
				storage,
				network: 'online',
				deploy: 'none'
			};
			const { loads, end } = await runTab(c, false, recent);
			expect(loads, storage).toBe(1);
			expect(end, storage).toBe('message');
		}
	});

	it("is fed by the root layout as modelled: SvelteKit's page.error, at each page shown", () => {
		// The model's layout hands startWhenShown the error page's error (runTab): so must the real
		// one, or an error page would count as a start (null) or no page would (a constant).
		const calls = [...ROOT_LAYOUT.matchAll(/startWhenShown\(([^)]*)\)/g)].map((m) => m[1]);
		expect(calls).toEqual(['page.error']);
		expect(ROOT_LAYOUT).toMatch(/\$effect\(\(\) => startWhenShown\(page\.error\)\)/);
		expect(ROOT_LAYOUT).toMatch(/import \{ page \} from '\$app\/state'/);
	});
});

describe("app.html's guard asks the server before it reloads", () => {
	afterEach(() => vi.unstubAllGlobals());

	type Answer = number | 'none' | 'never';

	/** A link of the head to a style sheet, as far as the guard uses one. */
	interface Sheet {
		rel: string;
		href: string;
		sheet: { cssRules: unknown[] } | null;
		parentNode: { insertBefore(good: Sheet, next: unknown): void; removeChild(gone: Sheet): void };
		nextSibling: null;
		cloneNode(): Sheet;
		onload?: () => void;
		onerror?: () => void;
	}

	/** One document: app.html's head script run, with the server's answer (a status) and the clock. */
	function open({
		storage = memoryStorage()
	}: { storage?: ReturnType<typeof memoryStorage> } = {}) {
		const clock = new Clock();
		const page = {
			clock,
			storage,
			answer: 'none' as Answer,
			text: '',
			online: true,
			reloads: 0,
			asked: [] as string[],
			/** The files the page has a modulepreload link for, and what a fetch of one answers. */
			links: [] as string[],
			file: 200 as Answer,
			/** Those the browser holds the app's page in place of, until one is asked for past its cache. */
			held: new Set<string>(),
			/** The host sends the page for them, or for this one, whatever it is asked past. */
			wrong: false as boolean | string,
			/** The style sheets of its head, and the attributes of <html>. */
			sheets: [] as Sheet[],
			/** While it loads, a second link is given the sheet the first one has, whatever is held since. */
			reuses: false,
			/** How many links were put in for one that failed. */
			placed: 0,
			attributes: new Set<string>(),
			/** What it answers one asked for past the cache, where not `file`. */
			past: undefined as Answer | undefined,
			/** How long an answer takes. */
			delay: 0,
			/** Those of them that came for the page itself. */
			arrive(...links: string[]) {
				for (const link of links) record(link, 'link');
			},
			failed: { hidden: true },
			/** Still being read: a style sheet of the head has not come. */
			loading: false,
			stopped: 0,
			win: {} as Record<string, unknown>,
			entry: {
				state: null as unknown,
				replaceState(state: unknown) {
					this.state = state;
				}
			},
			dispatch(type: string, event: unknown = {}) {
				for (const [name, run] of [...listeners]) if (name === type) run(event);
			},
			/** An import of the app's code that did not arrive, in Safari's words, or Chrome's with its name. */
			cut(code?: string) {
				page.fail(
					code
						? `Failed to fetch dynamically imported module: http://h${code}`
						: 'Importing a module script failed.'
				);
			},
			/** An import that failed, in a browser's words. */
			fail(words: string) {
				page.dispatch('unhandledrejection', {
					reason: new TypeError(words),
					preventDefault() {}
				});
			},
			/** A press on the message's link; whether the page took it in hand. */
			press(): boolean {
				let taken = false;
				const link = { style: {} };
				const closest = (selector: string) => (selector === '#start-failed a' ? link : null);
				page.dispatch('click', {
					target: { closest },
					button: 0,
					preventDefault: () => (taken = true)
				});
				return taken;
			},
			wait: (ms: number) => clock.drain(() => false, ms)
		};
		const listeners: [string, (event: unknown) => void][] = [];
		// As browsers do it: 250 entries, and none after them, unless the page asks for more.
		let limit = 250;
		const entries: { name: string; initiatorType: string }[] = [];
		const record = (name: string, initiatorType: string) => {
			if (entries.length < limit) entries.push({ name, initiatorType });
		};
		Object.assign(page.win, {
			addEventListener: (type: string, run: (event: unknown) => void) =>
				listeners.push([type, run]),
			document: {
				// The text size is not played: its part of the script ends at its first listener here.
				addEventListener(type: string, run: (event: unknown) => void) {
					if (type !== 'load') throw new Error(`${type} is not played`);
					listeners.push(["a link's load", run]);
				},
				getElementById: (id: string) => (id === 'start-failed' ? page.failed : null),
				querySelector: () => null,
				querySelectorAll: (selector: string) =>
					selector.includes('modulepreload') ? page.links.map((href) => ({ href })) : page.sheets,
				documentElement: {
					dataset: {},
					setAttribute: (name: string) => page.attributes.add(name),
					removeAttribute: (name: string) => page.attributes.delete(name)
				},
				get readyState() {
					return page.loading ? 'loading' : 'complete';
				},
				createElement: () => ({}),
				head: { appendChild() {} },
				body: {
					get innerText() {
						return page.text;
					}
				}
			},
			history: page.entry,
			location: { origin: 'http://h', reload: () => page.reloads++ },
			stop: () => page.stopped++,
			performance: {
				getEntriesByName: (url: string) => entries.filter((entry) => entry.name === url),
				setResourceTimingBufferSize: (size: number) => (limit = size)
			},
			fetch: (url: string, init?: RequestInit) => {
				page.asked.push(init ? `${url} ${init.cache}` : url);
				record(url, 'fetch');
				if (/^chrome-extension:/.test(url)) return Promise.reject(new TypeError('Failed to fetch'));
				const file = page.links.includes(url) && (!init || init.cache === 'reload');
				const past = init?.cache === 'reload' ? page.past : undefined;
				const answer = past ?? (file ? page.file : page.answer);
				if (answer === 'never') return new Promise(() => undefined);
				if (answer === 'none') return Promise.reject(new TypeError('Load failed'));
				const respond = () => {
					const wrong = page.wrong === true || page.wrong === url;
					if (init?.cache === 'reload' && !wrong) page.held.delete(url);
					const type = page.held.has(url) ? 'text/html' : 'text/javascript';
					return {
						status: answer,
						headers: new Headers({ 'content-type': type }),
						arrayBuffer: async () => new ArrayBuffer(0)
					};
				};
				if (!page.delay) return Promise.resolve(respond());
				return new Promise((resolve) => clock.at(page.delay, () => resolve(respond())));
			},
			navigator: {
				get onLine() {
					return page.online;
				},
				userAgent: ''
			},
			Date: { now: () => clock.now },
			setTimeout: (run: (value?: unknown) => void, ms: number, value?: unknown) =>
				clock.at(ms, () => run(value)),
			clearTimeout: (timer: unknown) => clock.cancel(timer),
			screen: { width: 390, height: 844 },
			localStorage: memoryStorage(),
			sessionStorage: storage,
			JSON,
			Error
		});
		page.win.window = page.win;
		createContext(page.win);
		runInContext(HEAD_SCRIPT, page.win);
		return page;
	}

	it('reloads once for a file gone, or cut on its way, and asks past the caches', async () => {
		for (const status of [404, 200]) {
			const page = open();
			page.answer = status;
			page.cut('/_app/immutable/entry/start.js');
			page.cut('/_app/immutable/entry/app.js');
			await page.wait(60_000);
			expect(page.reloads).toBe(1);
			expect(page.asked).toEqual(['http://h/_app/immutable/entry/start.js no-store']);
		}
	});

	it('leaves a page being left alone: no answer, no reload, and nothing said in its first 2 s', async () => {
		// iOS 17.5: the guard reloaded the page left, 2 of 6 (leave3-175-2).
		const page = open();
		page.cut();
		await page.wait(1900);
		expect(page.failed.hidden).toBe(true);
		page.dispatch('pagehide');
		await page.wait(60_000);
		expect(page.reloads).toBe(0);
		expect(page.asked[0]).toBe('/_app/version.json no-store');
		expect(page.storage.getItem('mybicocca:auto-reloads')).toBeNull();
	});

	it('takes a rejection with no reason in a page being left for its code cut off, and keeps it from the report', async () => {
		// Firefox 162 for Android: the page left 100 ms after its start rejected twice with nothing
		// (android-29-phone-firefox-3-part1, first wave); the desktop's names the module cut off.
		for (const leaving of [true, false]) {
			const page = open();
			if (leaving) page.dispatch('beforeunload');
			let prevented = 0;
			for (let k = 0; k < 2; k++)
				page.dispatch('unhandledrejection', {
					reason: undefined,
					preventDefault: () => prevented++
				});
			if (leaving) page.dispatch('pagehide');
			await page.wait(60_000);
			// Leaving: taken in hand, nothing reloaded. Staying: none of its business, as before.
			expect(prevented).toBe(leaving ? 2 : 0);
			expect(page.reloads).toBe(0);
		}
	});

	it('takes it so too in a tab whose start was repaired before: no message over a page being left', async () => {
		const storage = memoryStorage();
		storage.setItem('mybicocca:preload-reload-for', '-');
		const page = open({ storage });
		page.dispatch('beforeunload');
		let prevented = 0;
		for (let k = 0; k < 2; k++)
			page.dispatch('unhandledrejection', { reason: undefined, preventDefault: () => prevented++ });
		expect(prevented).toBe(2);
		expect(page.failed.hidden).toBe(true);
		page.dispatch('pagehide');
		await page.wait(1000);
		expect(page.failed.hidden).toBe(true);
		expect(page.reloads).toBe(0);
	});

	it('passes by a load or error whose target the browser denies as the page is left', () => {
		// Firefox 162 for Android, leaving /login while it loaded: "Permission denied to access property
		// 'target'" thrown in the sheets' check (android-29-phone-firefox-3-part2, first wave).
		const page = open();
		const denied = {
			get target(): never {
				throw new Error('Permission denied to access property "target"');
			}
		};
		expect(() => page.dispatch('error', denied)).not.toThrow();
		expect(() => page.dispatch("a link's load", denied)).not.toThrow();
		expect(page.reloads).toBe(0);
	});

	it('says so where nothing shows after 2 s without an answer, and reloads once one comes', async () => {
		const page = open();
		page.cut();
		await page.wait(2100);
		expect(page.failed.hidden).toBe(false);
		page.answer = 200;
		await page.wait(3000);
		expect(page.reloads).toBe(1);
	});

	it('never says so over a page that shows something', async () => {
		const page = open();
		page.text = 'E-Learning';
		page.cut();
		await page.wait(60_000);
		expect(page.failed.hidden).toBe(true);
		expect(page.reloads).toBe(0);
	});

	it('waits 10 s for an answer, then says so; a failing server is no answer', async () => {
		const silent = open();
		silent.answer = 'never';
		silent.cut();
		await silent.wait(9900);
		expect(silent.failed.hidden).toBe(true);
		await silent.wait(200);
		expect(silent.failed.hidden).toBe(false);
		expect(silent.reloads).toBe(0);
		const failing = open();
		failing.answer = 503;
		failing.cut();
		await failing.wait(60_000);
		expect(failing.failed.hidden).toBe(false);
		expect(failing.reloads).toBe(0);
	});

	it('asks again when the browser is online again, after its last question too', async () => {
		const page = open();
		page.cut();
		await page.wait(60_000);
		expect(page.asked).toHaveLength(4);
		page.answer = 200;
		page.dispatch('online');
		await page.wait(100);
		expect(page.reloads).toBe(1);
	});

	it('repairs a page gone back to, left before the answer or before its reload', async () => {
		const page = open();
		page.cut();
		await page.wait(100);
		page.dispatch('pagehide');
		page.answer = 200;
		await page.wait(60_000);
		expect(page.reloads).toBe(0);
		page.dispatch('pageshow', { persisted: true });
		await page.wait(100);
		expect(page.reloads).toBe(1);
		// That reload was cut short by another leaving: the page says so rather than stay blank.
		page.dispatch('pagehide');
		page.dispatch('pageshow', { persisted: true });
		expect(page.failed.hidden).toBe(false);
		expect(page.reloads).toBe(1);
	});

	describe('gone back to, its start cut short without a word', () => {
		/** Left 393 ms after its start, its files come and no failure told, and gone back to (Firefox 162). */
		async function back(storage = memoryStorage()) {
			const page = open({ storage });
			page.links = ['http://h/_app/start.js'];
			page.arrive(...page.links);
			page.answer = 200;
			await page.wait(393);
			page.dispatch('beforeunload');
			page.dispatch('pagehide');
			await page.wait(2000);
			page.dispatch('pageshow', { persisted: true });
			return page;
		}

		it('starts again once, 3 s after, and asks the server first', async () => {
			const page = await back();
			await page.wait(2900);
			expect(page.reloads).toBe(0);
			expect(page.asked).toEqual([]);
			await page.wait(200);
			expect(page.asked[0]).toBe('/_app/version.json no-store');
			expect(page.reloads).toBe(1);
			expect(JSON.parse(page.storage.getItem('mybicocca:auto-reloads')!)).toHaveLength(1);
		});

		it('leaves it alone where the app shows itself, before the look or before the answer', async () => {
			for (const shows of [1000, 3500]) {
				const page = await back();
				page.delay = 1000;
				await page.wait(shows);
				page.text = 'Servizi';
				await page.wait(60_000);
				expect(page.asked.length > 0).toBe(shows > 3000);
				expect(page.reloads).toBe(0);
				expect(page.failed.hidden).toBe(true);
				// It is not held for one reloading: a failure from here on is taken in hand.
				expect(page.win.__mybicoccaReloading).toBeFalsy();
			}
		});

		it('does not reload offline or without an answer: it says so, and goes on once one comes', async () => {
			for (const offline of [true, false]) {
				const page = await back();
				page.online = !offline;
				page.answer = 'none';
				await page.wait(60_000);
				expect(page.reloads).toBe(0);
				expect(page.failed.hidden).toBe(false);
				page.text = 'MyBicocca non si è avviata';
				page.online = true;
				page.answer = 200;
				page.dispatch('online');
				await page.wait(1000);
				expect(page.reloads).toBe(1);
			}
		});

		it('keeps to the six reloads in ten minutes, and says so', async () => {
			const storage = memoryStorage();
			const now = 1_800_000_000_000;
			const earlier = [1, 2, 3, 4, 5, 6].map((n) => now - n);
			storage.setItem('mybicocca:auto-reloads', JSON.stringify(earlier));
			const page = await back(storage);
			await page.wait(60_000);
			expect(page.reloads).toBe(0);
			expect(page.failed.hidden).toBe(false);
		});

		it('waits while the page is leaving again, and starts it once it is found to stay', async () => {
			// "Reload" pressed 2 s after, and stopped: told of the leaving, never of its end.
			const page = await back();
			await page.wait(2000);
			page.dispatch('beforeunload');
			await page.wait(25_000);
			expect(page.reloads).toBe(0);
			await page.wait(10_000);
			expect(page.reloads).toBe(1);
		});

		it('is not asked of a page that loads, one that had started, or one left again', async () => {
			// However slow its start: every page is told it is shown, as it has loaded.
			const fresh = open();
			fresh.dispatch('pageshow', { persisted: false });
			await fresh.wait(3500);
			const started = await back();
			started.win.__mybicoccaStarted = true;
			await started.wait(3500);
			const left = await back();
			await left.wait(1000);
			left.dispatch('pagehide');
			await left.wait(3500);
			for (const page of [fresh, started, left]) {
				expect(page.asked).toEqual([]);
				expect(page.reloads).toBe(0);
				expect(page.failed.hidden).toBe(true);
			}
		});
	});

	it('fetches the code again before it reloads: Safari keeps its failure for the next page', async () => {
		// iOS 17.5 and 26.5, the network gone for 3 s: the page reloaded failed again at once, with no
		// request for its code, and so did the message's own link, until the files had been fetched.
		const page = open();
		page.links = ['http://h/start.js', 'http://h/app.js'];
		page.answer = 200;
		page.file = 'never';
		page.cut();
		await page.wait(5000);
		expect(page.asked.slice(1)).toEqual(page.links);
		expect(page.reloads).toBe(0);
		expect(page.failed.hidden).toBe(true);
		// A slow network: said meanwhile, and reloaded for after 30 s all the same.
		await page.wait(6000);
		expect(page.failed.hidden).toBe(false);
		await page.wait(20_000);
		expect(page.reloads).toBe(1);
	});

	it("asks past the browser's cache for a file it holds the app's page in place of, and for no other", async () => {
		// The page of a version going live, its files asked of the one before: kept for a year, and the page
		// started from there no more, not even loaded again (Edge 159, 25 December 2026).
		const page = open();
		page.links = ['http://h/_app/start.js', 'http://h/_app/app.js', 'http://h/other.css'];
		page.held = new Set(page.links.slice(1));
		page.answer = 200;
		page.cut();
		await page.wait(5000);
		expect(page.asked.slice(1)).toEqual([...page.links, 'http://h/_app/app.js reload']);
		expect(page.held).toEqual(new Set(['http://h/other.css']));
		expect(page.reloads).toBe(1);
	});

	it('asks past the cache once for each file of a page whose host goes on sending the page', async () => {
		const storage = memoryStorage();
		storage.setItem('mybicocca:preload-reload-for', '-');
		const page = open({ storage });
		page.links = ['http://h/_app/start.js', 'http://h/_app/app.js'];
		page.held = new Set(page.links);
		page.wrong = true;
		page.answer = 200;
		// Given up at once, then the page looked at every 10 s, its message taken away.
		page.cut();
		await page.wait(1000);
		page.failed.hidden = true;
		await page.wait(120_000);
		expect(page.reloads).toBe(0);
		const past = page.asked.filter((asked) => asked.endsWith(' reload'));
		expect(past).toEqual(page.links.map((link) => `${link} reload`));
		expect(page.asked.filter((asked) => asked === page.links[0]).length).toBeGreaterThan(1);
	});

	it("starts again a page whose file came as a page, in Safari's words for it", async () => {
		// Not "Importing a module script failed", and unknown to the guard the page stayed blank.
		for (const words of [
			"'text/html' is not a valid JavaScript MIME type.",
			"'text/html' is not a valid JavaScript MIME type for module script 'http://h/_app/start.js'."
		]) {
			const page = open();
			page.links = ['http://h/_app/start.js'];
			page.held = new Set(page.links);
			page.answer = 200;
			page.fail(words);
			await page.wait(5000);
			expect(page.held.size).toBe(0);
			expect(page.reloads).toBe(1);
		}
	});

	it('asks past the cache again for a file whose answer was cut, the page left and gone back to', async () => {
		const page = open();
		page.links = ['http://h/_app/start.js'];
		page.held = new Set(page.links);
		page.answer = 200;
		page.past = 'none';
		page.cut();
		await page.wait(100);
		expect(page.asked.at(-1)).toBe('http://h/_app/start.js reload');
		page.dispatch('pagehide');
		await page.wait(1000);
		expect(page.reloads).toBe(0);
		expect(page.held.size).toBe(1);
		page.past = undefined;
		page.dispatch('pageshow', { persisted: true });
		await page.wait(100);
		expect(page.held.size).toBe(0);
		expect(page.reloads).toBe(1);
	});

	it('waits for the answer past the cache whoever asks, before it reloads', async () => {
		const page = open();
		page.links = ['http://h/_app/start.js'];
		page.held = new Set(page.links);
		page.answer = 200;
		page.delay = 1000;
		// Asked at 0 and 0.5 s: the second meets the held page at 2.5 s, the first's answer comes at 3 s.
		page.cut();
		await page.wait(500);
		page.dispatch('online');
		await page.wait(2400);
		expect(page.held.size).toBe(1);
		expect(page.reloads).toBe(0);
		await page.wait(1000);
		expect(page.held.size).toBe(0);
		expect(page.reloads).toBe(1);
		expect(page.asked.filter((asked) => asked.endsWith(' reload'))).toHaveLength(1);
	});

	it('starts again by itself, once, where giving up put every held file right', async () => {
		// Opened again in the tab that had used up its reload while the host was wrong: the right files
		// fetched, and the message all the same (Safari 17.5, 25 December 2026).
		const storage = memoryStorage();
		storage.setItem('mybicocca:preload-reload-for', '-');
		const start = async (wrong: boolean | string = false) => {
			const page = open({ storage });
			page.links = ['http://h/_app/start.js', 'http://h/_app/app.js'];
			page.held = new Set(page.links);
			page.wrong = wrong;
			page.answer = 200;
			// Two of its files fail together.
			page.cut();
			page.cut();
			await page.wait(60_000);
			return page;
		};
		// One still wrong: a start would fail for it.
		expect((await start('http://h/_app/app.js')).reloads).toBe(0);
		expect((await start()).reloads).toBe(1);
		expect(storage.getItem('mybicocca:preload-reload-for')).toBe('- mended');
		expect(JSON.parse(storage.getItem('mybicocca:auto-reloads')!)).toHaveLength(1);
		// Failed again for all that: said, and left to the person.
		const last = await start();
		expect(last.reloads).toBe(0);
		expect(last.failed.hidden).toBe(false);
	});

	it('starts again by itself once with storage blocked too, and never past the six reloads', async () => {
		const start = async (state: unknown, storage = blockedStorage() as never) => {
			const page = open({ storage });
			page.entry.state = state;
			page.links = ['http://h/_app/start.js'];
			page.held = new Set(page.links);
			page.answer = 200;
			page.cut();
			await page.wait(60_000);
			return page;
		};
		const page = await start({ mybicoccaStartReload: 1 });
		expect(page.reloads).toBe(1);
		expect((await start(page.entry.state)).reloads).toBe(0);
		const now = 1_800_000_000_000;
		const six = { mybicoccaAutoReloads: [1, 2, 3, 4, 5, 6].map((n) => now - n) };
		expect((await start(six, memoryStorage() as never)).reloads).toBe(0);
	});

	it('does not start again by itself a page being left, or one a person loads', async () => {
		for (const act of ['beforeunload', 'pagehide', 'press']) {
			const storage = memoryStorage();
			storage.setItem('mybicocca:preload-reload-for', '-');
			const page = open({ storage });
			page.links = ['http://h/_app/start.js'];
			page.held = new Set(page.links);
			page.answer = 200;
			page.delay = 1000;
			page.cut();
			await page.wait(500);
			if (act === 'press') page.press();
			else page.dispatch(act);
			await page.wait(5000);
			expect(page.reloads).toBe(act === 'press' ? 1 : 0);
			expect(storage.getItem('mybicocca:preload-reload-for')).toBe('-');
		}
	});

	it("starts at the first press of the message's link, once the host is right again", async () => {
		// Given up while the host still sent the page for a file, the one answer past the cache used up.
		const storage = memoryStorage();
		storage.setItem('mybicocca:preload-reload-for', '-');
		const page = open({ storage });
		page.links = ['http://h/_app/start.js', 'http://h/_app/app.js'];
		page.held = new Set(page.links);
		page.wrong = true;
		page.answer = 200;
		page.cut();
		await page.wait(1000);
		expect(page.failed.hidden).toBe(false);
		page.wrong = false;
		page.delay = 500;
		const before = page.asked.length;
		expect(page.press()).toBe(true);
		await page.wait(300);
		// Pressed again meanwhile: the same try.
		expect(page.press()).toBe(true);
		expect(page.reloads).toBe(0);
		await page.wait(1000);
		expect(page.held.size).toBe(0);
		expect(page.reloads).toBe(1);
		expect(page.asked.slice(before)).toHaveLength(4);
		await page.wait(20_000);
		expect(page.reloads).toBe(1);
	});

	it('does not bring back a page left after a press', async () => {
		// Its files still answering, never coming, or failed 20 ms before the page says it goes (iOS).
		for (const [file, delay, leaves] of [
			[200, 1000, 500],
			['never', 0, 500],
			['none', 0, 20]
		] as const)
			for (const how of ['beforeunload', 'pagehide']) {
				const page = open();
				page.links = ['http://h/_app/start.js'];
				page.file = file;
				page.delay = delay;
				page.press();
				await page.wait(leaves);
				page.dispatch(how);
				await page.wait(20_000);
				expect(page.reloads).toBe(0);
				if (how !== 'pagehide') continue;
				// Gone back to: the link works again.
				page.dispatch('pageshow', { persisted: true });
				page.file = 200;
				page.delay = 100;
				page.press();
				await page.wait(1000);
				expect(page.reloads).toBe(1);
			}
	});

	/** A style sheet of the page's head as the browser has it: held as the app's page, or whole. */
	function sheetOf(page: ReturnType<typeof open>, name: string, held: boolean): Sheet {
		const href = `http://h/_app/${name}.css`;
		const link = (rules: number): Sheet => ({
			rel: 'stylesheet',
			href,
			sheet: { cssRules: Array(rules) },
			nextSibling: null,
			cloneNode: () => link(0),
			parentNode: {
				insertBefore(good) {
					page.placed++;
					page.sheets.splice(page.sheets.findIndex((s) => s.href === href) + 1, 0, good);
					// Loaded 100 ms later, from what the browser now holds.
					page.clock.at(100, () => {
						const bad = page.held.has(href) || (page.loading && page.reuses);
						good.sheet = { cssRules: Array(bad ? 0 : 5) };
						(bad ? good.onerror : good.onload)?.();
					});
				},
				removeChild: (gone) => void page.sheets.splice(page.sheets.indexOf(gone), 1)
			}
		});
		if (held) {
			page.held.add(href);
			page.links.push(href);
		}
		const sheet = link(held ? 0 : 5);
		page.sheets.push(sheet);
		return sheet;
	}
	const rules = (page: ReturnType<typeof open>) =>
		page.sheets.map((sheet) => sheet.sheet?.cssRules.length);

	it('puts the good style sheet in place of one that came as the page, told by either sign', async () => {
		// Safari 15.5 to 18.6: the app started without its main sheet, at every load, and said nothing.
		// Edge 159 tells its load, with no rules in it.
		for (const sign of ['error', "a link's load", 'no rules'] as const) {
			const page = open();
			page.delay = 200;
			const ui = sheetOf(page, 'ui', true);
			sheetOf(page, 'shell', false);
			if (sign !== 'no rules') page.dispatch(sign, { target: ui });
			else {
				page.dispatch('DOMContentLoaded');
				page.dispatch('load');
			}
			expect(page.attributes.has('data-sheet-late')).toBe(true);
			await page.wait(600);
			expect(rules(page)).toEqual([5, 5]);
			expect(page.sheets[0]).not.toBe(ui);
			expect(page.attributes.has('data-sheet-late')).toBe(false);
			expect(page.asked).toEqual([ui.href, `${ui.href} reload`]);
			expect(page.reloads).toBe(0);
		}
	});

	it('puts it in place once the page has loaded, where a loading page is given the bad one again', async () => {
		const page = open();
		page.loading = page.reuses = true;
		const ui = sheetOf(page, 'ui', true);
		page.dispatch('error', { target: ui });
		await page.wait(1000);
		expect(rules(page)).toEqual([0]);
		expect(page.attributes.has('data-sheet-late')).toBe(true);
		page.dispatch('DOMContentLoaded');
		page.loading = false;
		page.dispatch('load');
		await page.wait(200);
		expect(rules(page)).toEqual([5]);
		expect(page.attributes.has('data-sheet-late')).toBe(false);
		expect(page.asked).toEqual([ui.href, `${ui.href} reload`]);
	});

	it('never hides the running app for a sheet it asks for, and puts that in place too', async () => {
		for (const file of [200, 'never'] as const) {
			const page = open();
			page.text = 'E-Learning';
			sheetOf(page, 'ui', false);
			page.dispatch('DOMContentLoaded');
			page.dispatch('load');
			const later = sheetOf(page, 'map', true);
			page.file = file;
			page.delay = 200;
			page.dispatch(file === 200 ? "a link's load" : 'error', { target: later });
			for (let i = 0; i < 7; i++) {
				expect(page.attributes.size).toBe(0);
				await page.wait(100);
			}
			expect(rules(page)).toEqual(file === 200 ? [5, 5] : [5, 0]);
		}
	});

	it('leaves the page as it is, once shown, where the sheet does not come right', async () => {
		// Still the page; no answer (hidden 3 s at most); no network.
		for (const [how, ms] of [
			['wrong', 200],
			['never', 3000],
			['none', 200]
		] as const) {
			const page = open();
			page.text = 'E-Learning';
			const ui = sheetOf(page, 'ui', true);
			if (how === 'wrong') page.wrong = true;
			else page.file = how;
			page.dispatch('DOMContentLoaded');
			page.dispatch('error', { target: ui });
			await page.wait(ms - 50);
			expect(page.attributes.has('data-sheet-late')).toBe(how === 'never');
			await page.wait(100);
			expect(page.attributes.has('data-sheet-late')).toBe(false);
			// Told again, by its other sign too: no second try.
			page.dispatch('error', { target: ui });
			page.dispatch('load');
			await page.wait(60_000);
			expect(page.asked).toEqual(how === 'wrong' ? [ui.href, `${ui.href} reload`] : [ui.href]);
			expect(page.sheets).toEqual([ui]);
			expect(page.placed).toBe(0);
			expect(page.reloads).toBe(0);
		}
	});

	it('fetches no style sheet that is whole, of an extension, or added since the page came', async () => {
		const page = open();
		const whole = sheetOf(page, 'ui', false);
		page.dispatch('error', { target: whole });
		page.dispatch("a link's load", { target: whole });
		page.dispatch('error', {
			target: { ...whole, href: 'chrome-extension://x/_app/a.css', sheet: null }
		});
		page.dispatch('error', { target: page.win });
		page.dispatch('DOMContentLoaded');
		// Still loading as the page's load is told: its own events will say.
		sheetOf(page, 'late', false).sheet = null;
		page.dispatch('load');
		await page.wait(5000);
		expect(page.asked).toEqual([]);
		expect(page.attributes.size).toBe(0);
	});

	it('gives a second press its own time, the first one left and gone back to', async () => {
		const page = open();
		page.links = ['http://h/_app/start.js'];
		page.file = 'none';
		page.press();
		page.dispatch('pagehide');
		await page.wait(2000);
		page.dispatch('pageshow', { persisted: true });
		await page.wait(7000);
		// Pressed at 9 s: the first press's 10 s end while the files are on their way.
		page.file = 200;
		page.delay = 3000;
		page.press();
		await page.wait(2900);
		expect(page.reloads).toBe(0);
		await page.wait(200);
		expect(page.reloads).toBe(1);
	});

	it('loads the page after a press all the same, files that never come or fail notwithstanding', async () => {
		for (const [file, ms] of [
			['never', 10_000],
			['none', 1000]
		] as const) {
			const page = open();
			page.links = ['http://h/_app/start.js'];
			page.file = file;
			page.press();
			await page.wait(ms - 100);
			expect(page.reloads).toBe(0);
			await page.wait(200);
			expect(page.reloads).toBe(1);
		}
	});

	it('does not reload a page left while it fetches the code again', async () => {
		const page = open();
		page.links = ['http://h/start.js'];
		page.answer = 200;
		page.file = 'none';
		page.cut();
		await page.wait(1000);
		page.answer = 'none';
		await page.wait(60_000);
		expect(page.reloads).toBe(0);
	});

	it('fetches the code again when it gives up, for the page its link loads', async () => {
		const storage = memoryStorage();
		storage.setItem('mybicocca:preload-reload-for', '-');
		const page = open({ storage });
		page.links = ['http://h/start.js'];
		page.cut();
		await page.wait(100);
		expect(page.failed.hidden).toBe(false);
		expect(page.asked).toEqual(['http://h/start.js']);
		expect(page.reloads).toBe(0);
	});

	it('repairs a start whose file Safari leaves unanswered for good, the page empty without a word', async () => {
		// iOS 26.5, the network gone for 3 s: no rejection, nothing shown, 19 s after it was back.
		const page = open();
		page.links = ['http://h/start.js', 'http://h/app.js'];
		page.arrive('http://h/start.js');
		page.answer = 200;
		await page.wait(11_000);
		expect(page.asked).toEqual(['/_app/version.json no-store', ...page.links]);
		expect(page.reloads).toBe(0);
		await page.wait(1500);
		expect(page.reloads).toBe(1);
	});

	it('leaves a slow start alone: its own files come before those fetched later', async () => {
		const page = open();
		page.links = ['http://h/start.js', 'http://h/app.js'];
		page.answer = 200;
		await page.wait(10_500);
		page.arrive(...page.links);
		await page.wait(60_000);
		expect(page.asked).toEqual(['/_app/version.json no-store', ...page.links]);
		expect(page.reloads).toBe(0);
		// Slower still: no fetch comes in time, but one of the page's own files does, each round.
		const slower = open();
		slower.links = ['a', 'b', 'c', 'd'].map((name) => `http://h/${name}.js`);
		slower.answer = 200;
		slower.file = 'never';
		for (const link of slower.links) {
			await slower.wait(20_000);
			slower.arrive(link);
		}
		await slower.wait(60_000);
		expect(slower.reloads).toBe(0);
	});

	it("reloads whatever a browser extension adds to the page: only the app's own files are fetched", async () => {
		const page = open();
		page.links = ['http://h/start.js', 'chrome-extension://abc/style.css'];
		page.answer = 200;
		page.cut();
		await page.wait(1000);
		expect(page.asked.slice(1)).toEqual(['http://h/start.js']);
		expect(page.reloads).toBe(1);
	});

	it('reloads an empty page none of whose requests is answered, the one to the server included', async () => {
		// iOS 26.5, the network gone for 3 s after 0.4 s: the page stood empty for a minute after it was
		// back, still loading, and not one request reached the server. The same in Firefox 115 where a
		// style sheet never comes.
		const page = open();
		page.links = ['http://h/start.js', 'http://h/ui.css'];
		page.answer = page.file = 'never';
		page.loading = true;
		await page.wait(24_900);
		expect(page.reloads).toBe(0);
		await page.wait(200);
		expect(page.reloads).toBe(1);
		await page.wait(120_000);
		expect(page.reloads).toBe(1);
		// The page reloaded ends the same way: said, once what it waits for is stopped.
		const again = open({ storage: page.storage });
		again.links = page.links;
		again.answer = again.file = 'never';
		again.loading = true;
		await again.wait(120_000);
		expect(again.reloads).toBe(0);
		expect(again.stopped).toBeGreaterThan(0);
		expect(again.failed.hidden).toBe(false);
	});

	it('leaves a start of many files alone, past the 250 timing entries a browser keeps', async () => {
		// Chrome 160, every answer 2 s late: a page about to show was reloaded after 43 s.
		const page = open();
		page.answer = 200;
		const files = (from: number) =>
			Array.from({ length: 100 }, (_, i) => `http://h/${from + i}.js`);
		page.links = files(0);
		page.arrive(...page.links.slice(1));
		await page.wait(10_500);
		page.arrive(page.links[0]!);
		page.links = [...page.links, ...files(100)];
		await page.wait(12_000);
		page.arrive(...page.links.slice(100));
		await page.wait(60_000);
		expect(page.reloads).toBe(0);
	});

	it('does not reload for a file that comes while the server is asked: the page may be drawn', async () => {
		// Chrome 160, every answer 2 s late: shown at 41 s, thrown away at 44 s.
		const page = open();
		page.links = ['http://h/start.js', 'http://h/app.js'];
		page.arrive('http://h/start.js');
		page.answer = 200;
		page.delay = 2000;
		await page.wait(14_500);
		expect(page.win.__mybicoccaReloading).toBe(true);
		page.arrive('http://h/app.js');
		page.text = 'E-Learning';
		await page.wait(60_000);
		expect(page.reloads).toBe(0);
		expect(page.failed.hidden).toBe(true);
		// So a file that fails later is still repaired.
		expect(page.win.__mybicoccaReloading).toBe(false);
	});

	it('still reloads where the late file fails while the server is asked', async () => {
		const page = open();
		page.links = ['http://h/start.js', 'http://h/app.js'];
		page.arrive('http://h/start.js');
		page.answer = 200;
		page.delay = 2000;
		await page.wait(14_500);
		expect(page.win.__mybicoccaReloading).toBe(true);
		// A failed file is recorded as one that came, and its import fails.
		page.arrive('http://h/app.js');
		page.cut('/app.js');
		await page.wait(60_000);
		expect(page.reloads).toBe(1);
	});

	it('still reloads once it has said so offline: a file may have ended as a failure', async () => {
		const page = open();
		page.links = ['http://h/start.js'];
		page.answer = page.file = 'never';
		page.online = false;
		await page.wait(26_000);
		expect(page.failed.hidden).toBe(false);
		page.arrive('http://h/start.js');
		page.online = true;
		page.answer = page.file = 200;
		page.dispatch('online');
		await page.wait(1000);
		expect(page.reloads).toBe(1);
	});

	it('gives a server that answers a minute more for its files, then asks it before a reload', async () => {
		// At 5 KB a second the start's largest file holds up all the others for over half a minute.
		const page = open();
		page.links = ['http://h/start.js', 'http://h/boot.js'];
		page.answer = 200;
		page.file = 'never';
		await page.wait(69_900);
		expect(page.reloads).toBe(0);
		expect(page.failed.hidden).toBe(true);
		await page.wait(10_200);
		expect(page.reloads).toBe(0);
		expect(page.failed.hidden).toBe(false);
		await page.wait(20_000);
		expect(page.reloads).toBe(1);
	});

	it('stops no page on its way to another: the leaving would end with it', async () => {
		const storage = memoryStorage();
		storage.setItem('mybicocca:preload-reload-for', '-');
		const page = open({ storage });
		page.links = ['http://h/ui.css'];
		page.answer = page.file = 'never';
		page.loading = true;
		await page.wait(20_000);
		page.dispatch('beforeunload');
		await page.wait(60_000);
		expect(page.stopped).toBe(0);
		expect(page.reloads).toBe(0);
	});

	it('does not reload a silent page that is offline: it says so', async () => {
		const page = open();
		page.links = ['http://h/start.js'];
		page.answer = page.file = 'never';
		page.online = false;
		await page.wait(60_000);
		expect(page.reloads).toBe(0);
		expect(page.failed.hidden).toBe(false);
	});

	it("has its message in the page before the app's own script, where the reading may stop", () => {
		expect(APP_HTML.indexOf('id="start-failed"')).toBeLessThan(
			APP_HTML.indexOf('%sveltekit.body%')
		);
	});

	it('has a named ring for a slow start, which this guard still takes for an empty page', () => {
		const ring = /<div id="starting" role="progressbar" aria-label="[^"]+"><\/div>/.exec(APP_HTML);
		expect(ring).not.toBeNull();
		expect(ring!.index).toBeLessThan(APP_HTML.indexOf('%sveltekit.body%'));
		expect(ROOT_LAYOUT).toContain("document.getElementById('starting')?.remove();");
	});

	it('says so on an empty page without a word whose network is gone, and mends it once back', async () => {
		const page = open();
		page.links = ['http://h/start.js'];
		page.online = false;
		page.file = 'none';
		await page.wait(10_100);
		expect(page.failed.hidden).toBe(false);
		page.online = true;
		page.answer = page.file = 200;
		page.dispatch('online');
		await page.wait(100);
		expect(page.reloads).toBe(1);
	});

	it('does not look at all at a page that shows something, or one being left', async () => {
		const shown = open();
		shown.links = ['http://h/start.js'];
		shown.answer = 200;
		shown.text = 'E-Learning';
		await shown.wait(60_000);
		expect(shown.asked).toEqual([]);
		const left = open();
		left.links = ['http://h/start.js'];
		left.file = 'none';
		await left.wait(60_000);
		expect(left.reloads).toBe(0);
		expect(left.failed.hidden).toBe(true);
	});

	it('leaves alone an app that started meanwhile', async () => {
		const page = open();
		page.cut();
		await page.wait(100);
		page.win.__mybicoccaStarted = true;
		page.answer = 200;
		await page.wait(60_000);
		expect(page.reloads).toBe(0);
		expect(page.failed.hidden).toBe(true);
	});

	it('takes its message away once the app starts all the same, whatever it was said for', async () => {
		for (const online of [true, false]) {
			const page = open();
			page.online = online;
			page.cut();
			await page.wait(2100);
			expect(page.failed.hidden).toBe(false);
			// Another try of the same import went well: the app's own markStarted.
			vi.resetModules();
			vi.stubGlobal('window', page.win);
			vi.stubGlobal('document', page.win.document);
			vi.stubGlobal('history', page.entry);
			(await import('./preloadRecovery.ts')).markStarted();
			vi.unstubAllGlobals();
			expect(page.failed.hidden).toBe(true);
			page.text = 'E-Learning';
			page.online = true;
			page.answer = 200;
			page.dispatch('online');
			await page.wait(60_000);
			expect(page.failed.hidden).toBe(true);
			expect(page.reloads).toBe(0);
		}
	});

	it('covers no page that shows something as the network goes', async () => {
		const page = open();
		page.text = 'E-Learning';
		page.cut();
		await page.wait(100);
		page.online = false;
		await page.wait(60_000);
		expect(page.failed.hidden).toBe(true);
	});

	it('covers no started app gone back to, whose reload was cut short', async () => {
		const page = open();
		page.answer = 200;
		page.cut();
		await page.wait(100);
		expect(page.reloads).toBe(1);
		page.win.__mybicoccaStarted = true;
		page.dispatch('pagehide');
		page.dispatch('pageshow', { persisted: true });
		expect(page.failed.hidden).toBe(true);
	});

	it("counts one reload, not two, where the app's own recovery meets the same failure", async () => {
		for (const first of ['guard', 'recovery'] as const) {
			const page = open();
			page.answer = 200;
			vi.resetModules();
			vi.stubGlobal('window', page.win);
			const recovery = await import('./preloadRecovery.ts');
			const target = new EventTarget();
			recovery.installPreloadRecovery({
				target,
				storage: page.storage,
				history: page.entry,
				isOnline: () => true,
				isStarting: () => true,
				isStale: async () => false,
				reload: () => page.reloads++,
				now: () => page.clock.now,
				ask: async () => 'there',
				leaving: {
					leaving: () => ({ since: 0, gone: false }),
					later: (run, ms) => page.clock.at(ms, run),
					staying: () => undefined
				}
			});
			const event = Object.assign(new Event('vite:preloadError'), {
				payload: new TypeError('Importing a module script failed.')
			});
			if (first === 'recovery') target.dispatchEvent(event);
			page.cut();
			if (first === 'guard') {
				await settle();
				target.dispatchEvent(event);
			}
			await page.wait(60_000);
			expect(page.reloads, first).toBe(1);
			expect(JSON.parse(page.storage.getItem('mybicocca:auto-reloads')!), first).toHaveLength(1);
			vi.unstubAllGlobals();
		}
	});
});
