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

type Failing = 'start' | 'layout' | 'route' | 'dynamic';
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

/** A clock and the timers of one document, run in order. */
class Clock {
	now = 1_800_000_000_000;
	#queue: { at: number; run: () => void }[] = [];
	at(ms: number, run: () => void) {
		this.#queue.push({ at: this.now + Math.max(0, ms), run });
		this.#queue.sort((a, b) => a.at - b.at);
	}
	/** Runs the timers until none is left or `stop` says so. */
	drain(stop: () => boolean) {
		while (this.#queue.length && !stop()) {
			const next = this.#queue.shift()!;
			this.now = Math.max(this.now, next.at);
			next.run();
		}
		this.#queue = [];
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
				getElementById: (id: string) => (id === 'start-failed' ? failed : null),
				querySelector: () => null,
				documentElement: { dataset: {} },
				createElement: () => ({}),
				head: { appendChild() {} }
			},
			history: entry,
			location: { reload: () => (reloaded = true) },
			navigator: {
				get onLine() {
					return online;
				},
				userAgent: ''
			},
			Date: { now: () => clock.now },
			setTimeout: (run: () => void, ms: number) => clock.at(ms, run),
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
			clock.at(60, () => (entry.state = { 'sveltekit:metadata': { historyIndex: load } }));
			if (failing === 'layout' || failing === 'route') {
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
		// Promises (the version check) settle between timers.
		const settle = async () => {
			for (let i = 0; i < 5; i++) await Promise.resolve();
		};
		clock.drain(stop);
		await settle();
		clock.drain(stop);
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
for (const failing of ['start', 'layout', 'route', 'dynamic'] as const)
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
			if (c.failing === 'start')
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
