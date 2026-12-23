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
/** The head's script: the leaving, the guard of the start, and the rest it holds. */
const HEAD_SCRIPT = /<script>([\s\S]*?)<\/script>/.exec(APP_HTML)![1];

type Failing = 'start' | 'layout' | 'route' | 'dynamic';
type Mode = 'permanent' | 'once' | 'after 31 s';
type Network = 'online' | 'offline' | 'offline, then online';

interface Case {
	failing: Failing;
	mode: Mode;
	storage: 'working' | 'blocked';
	network: Network;
	deploy: boolean;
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
	/** The old layout: the error page counted as a start the moment it mounted. */
	startsOnErrorPage = false
): Promise<{ loads: number; end: End; times: number[] }> {
	const clock = new Clock();
	const storage = memoryStorage();
	const entry = {
		state: null as unknown,
		replaceState(state: unknown) {
			this.state = JSON.parse(JSON.stringify(state));
		}
	};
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
		const delay = c.mode === 'after 31 s' ? 31_000 : 100;
		const missing = (file: string) =>
			new TypeError(`Failed to fetch dynamically imported module: http://h/_app/immutable/${file}`);
		const preloadError = (file: string) =>
			target.dispatchEvent(
				Object.assign(new Event('vite:preloadError'), { payload: missing(file) })
			);
		/** SvelteKit's page: shown, and counted as a start once it stays (routes/+layout.svelte). */
		const showPage = () => {
			shown = true;
			clock.at(recovery.STARTED_AFTER_MS, () => recovery.markStarted());
		};
		/** The error page, drawn inside the root layout: no start, and its own call to reload. */
		const showError = (file: string) => {
			errorPage = true;
			if (startsOnErrorPage) recovery.markStarted();
			recovery.reloadIfStarting({ ...options, code: `http://h/_app/immutable/${file}` });
		};

		if (c.failing === 'start' && fails) {
			clock.at(delay, () =>
				dispatch('unhandledrejection', { reason: missing('entry/start.js'), preventDefault() {} })
			);
		} else {
			// The start ran: the hooks install the recovery (hooks.client.ts).
			clock.at(50, () =>
				recovery.installPreloadRecovery({
					...options,
					target,
					isStale: async () => server.version !== version
				})
			);
			if ((c.failing === 'layout' || c.failing === 'route') && fails) {
				const file = c.failing === 'layout' ? 'nodes/0.js' : 'nodes/7.js';
				clock.at(delay, () => {
					preloadError(file);
					showError(file);
				});
			} else {
				clock.at(80, showPage);
				if (c.failing === 'dynamic' && fails)
					clock.at(c.mode === 'after 31 s' ? 31_000 : 2000, () => preloadError('chunks/lazy.js'));
			}
		}
		if (c.deploy && load === 1) clock.at(delay + 10, () => (server.version = 2));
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
			return { loads: load, end, times };
		}
		// A reload: the next document, a moment later.
		clock.now += 300;
	}
	return { loads: 41, end, times };
}

const cases: Case[] = [];
for (const failing of ['start', 'layout', 'route', 'dynamic'] as const)
	for (const mode of ['permanent', 'once', 'after 31 s'] as const)
		for (const storage of ['working', 'blocked'] as const)
			for (const network of ['online', 'offline', 'offline, then online'] as const)
				for (const deploy of [false, true]) cases.push({ failing, mode, storage, network, deploy });

const named = (c: Case) =>
	`${c.failing} ${c.mode}, storage ${c.storage}, ${c.network}${c.deploy ? ', a deploy between' : ''}`;

describe('the recovery of a start whose code did not arrive', () => {
	afterEach(() => vi.unstubAllGlobals());

	it.each(cases.map((c) => [named(c), c] as const))('%s', async (_name, c) => {
		// Two tabs: each keeps its own count, so each is bounded on its own.
		for (const tab of [1, 2]) {
			const { loads, end, times } = await runTab(c);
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
		}
	});

	it('stops at six reloads of its own even when every start seems to succeed', async () => {
		// The old hole: the error page drawn inside the layout counted as a start and cleared the list
		// of the code reloaded for. The count of the app's own reloads holds on its own.
		for (const failing of ['layout', 'route'] as const)
			for (const mode of ['permanent', 'after 31 s'] as const) {
				const c: Case = { failing, mode, storage: 'working', network: 'online', deploy: false };
				const { loads, end } = await runTab(c, true);
				expect(loads).toBe(7);
				expect(end).toBe('error page');
			}
	});
});
