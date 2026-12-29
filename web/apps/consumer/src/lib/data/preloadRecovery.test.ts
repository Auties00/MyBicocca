import { describe, expect, it, vi } from 'vitest';
import {
	askServer,
	ASK_AGAIN_MS,
	AUTO_RELOAD_WINDOW_MS,
	claimAutoReload,
	failedCode,
	installPreloadRecovery,
	isCodeLoadError,
	LEAVE_CAP_MS,
	MAX_AUTO_RELOADS,
	markStarted,
	MAX_START_RELOADS,
	reloadIfStarting,
	RETRY_FAILED_MS,
	RETRY_LIMIT_MS,
	retryCode,
	NEW_VERSION,
	START_RELOAD_STEP_MS,
	reloadUnlessLeaving,
	type Leaving,
	type PreloadRecoveryOptions
} from './preloadRecovery.ts';

/** A page that may be leaving, and the timers a held reload waits on, run by hand. */
function page(leaving: Leaving = { since: 0, gone: false }) {
	const timers: { run: () => void; ms: number }[] = [];
	const inputs: (() => void)[] = [];
	const options = {
		leaving: () => leaving,
		now: () => 100_000,
		later: (run: () => void, ms: number) => void timers.push({ run, ms }),
		staying: (run: () => void) => void inputs.push(run)
	};
	/** A press or a key, as app.html clears the leaving for it first. */
	const input = () => {
		leaving.since = 0;
		for (const run of inputs) run();
	};
	return { leaving, timers, options, input };
}

/** A history entry whose state a reload keeps. */
function entry() {
	return {
		state: null as unknown,
		replaceState(state: unknown) {
			this.state = state;
		}
	};
}

function memoryStorage() {
	const map = new Map<string, string>();
	return {
		getItem: (key: string) => map.get(key) ?? null,
		setItem: (key: string, value: string) => void map.set(key, value)
	};
}

/** Vite's event for a chunk: by default one the network did not deliver. */
function preloadError(
	payload: unknown = new TypeError('Failed to fetch dynamically imported module: /_app/x.js')
) {
	return Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload });
}

function setup(options: Partial<PreloadRecoveryOptions> = {}) {
	const target = new EventTarget();
	const reload = vi.fn();
	const isStale = vi.fn(options.isStale ?? (() => Promise.resolve(true)));
	const dispose = installPreloadRecovery({
		target,
		storage: memoryStorage(),
		isOnline: () => true,
		isStarting: () => false,
		reload,
		now: () => 100_000,
		history: entry(),
		ask: () => Promise.resolve('there'),
		...options,
		isStale
	});
	/** Dispatches the error and waits for the version check it sets off. */
	const fail = async (payload?: unknown) => {
		target.dispatchEvent(preloadError(payload));
		await new Promise((done) => setTimeout(done));
	};
	return { fail, reload, isStale, dispose };
}

describe('installPreloadRecovery', () => {
	it('reloads at once when the code of the first page does not load', async () => {
		const { fail, reload, isStale } = setup({
			isStale: () => Promise.resolve(false),
			isStarting: () => true
		});
		await fail();
		expect(isStale).not.toHaveBeenCalled();
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('leaves the error to SvelteKit, never an undefined module in its place', async () => {
		const target = new EventTarget();
		installPreloadRecovery({
			target,
			storage: memoryStorage(),
			isOnline: () => true,
			isStarting: () => true,
			isStale: () => Promise.resolve(false),
			reload: vi.fn(),
			now: () => 100_000
		});
		const event = preloadError();
		target.dispatchEvent(event);
		expect(event.defaultPrevented).toBe(false);
	});

	it('does not reload a starting app it could not remember reloading', async () => {
		const denied = () => {
			throw new Error('denied');
		};
		const { fail, reload } = setup({
			isStarting: () => true,
			storage: { getItem: denied, setItem: denied }
		});
		await fail();
		expect(reload).not.toHaveBeenCalled();
	});

	it('leaves alone a module that loaded and threw as it ran', async () => {
		const { fail, reload, isStale } = setup({ isStarting: () => true });
		await fail(new DOMException('The operation is insecure.', 'SecurityError'));
		expect(isStale).not.toHaveBeenCalled();
		expect(reload).not.toHaveBeenCalled();
	});

	it('holds a starting app’s reload while the page is leaving, and keeps no cooldown for it', async () => {
		const storage = memoryStorage();
		const { leaving, timers, options } = page({ since: 99_000, gone: false });
		const { fail, reload } = setup({ isStarting: () => true, storage, leaving: options });
		await fail();
		expect(reload).not.toHaveBeenCalled();
		expect(timers.map((t) => t.ms)).toEqual([LEAVE_CAP_MS - 1_000]);
		leaving.gone = true;
		timers[0].run();
		expect(reload).not.toHaveBeenCalled();
		expect(Number(storage.getItem('mybicocca:preload-reload-at'))).toBe(0);
	});

	it('reloads a starting app whose leaving was called off, the page still there', async () => {
		const { timers, options } = page({ since: 99_000, gone: false });
		const { fail, reload } = setup({ isStarting: () => true, leaving: options });
		await fail();
		timers[0].run();
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('holds the reload for a new version while the page is leaving', async () => {
		const { leaving, timers, options } = page({ since: 99_000, gone: false });
		const { fail, reload } = setup({ leaving: options });
		await fail();
		expect(reload).not.toHaveBeenCalled();
		leaving.gone = true;
		timers[0].run();
		expect(reload).not.toHaveBeenCalled();
	});

	it('reloads a starting app only once within the cooldown', async () => {
		const { fail, reload } = setup({ isStarting: () => true });
		await fail();
		await fail();
		expect(reload).toHaveBeenCalledTimes(1);
	});

	/** The starts of one tab, each a page of its own sharing the tab's storage; timers run at once. */
	function starts() {
		const storage = memoryStorage();
		const reload = vi.fn();
		const waits: number[] = [];
		const leaving = {
			leaving: () => ({ since: 0, gone: false }),
			now: () => 100_000,
			later: (run: () => void, ms: number) => {
				waits.push(ms);
				run();
			},
			staying: () => undefined
		};
		const start = () => setup({ isStarting: () => true, storage, reload, leaving });
		return { start, reload, waits, storage };
	}
	const missing = (file: string) =>
		new TypeError(`Failed to fetch dynamically imported module: http://127.0.0.1/_app/${file}.js`);

	it('reloads a start again in the cooldown for code further on, never twice for the same', async () => {
		const { start, reload } = starts();
		await start().fail(missing('start'));
		expect(reload).toHaveBeenCalledTimes(1);
		await start().fail(missing('start'));
		expect(reload).toHaveBeenCalledTimes(1);
		await start().fail(missing('layout'));
		expect(reload).toHaveBeenCalledTimes(2);
		await start().fail(missing('page'));
		expect(reload).toHaveBeenCalledTimes(3);
		for (const file of ['four', 'five', 'six']) await start().fail(missing(file));
		expect(reload).toHaveBeenCalledTimes(MAX_START_RELOADS);
		await start().fail(missing('seven'));
		expect(reload).toHaveBeenCalledTimes(MAX_START_RELOADS);
	});

	it('does not restart a start for good on a line where a file fails 31 s in each time', async () => {
		const storage = memoryStorage();
		const reload = vi.fn();
		let time = 100_000;
		const leaving = {
			leaving: () => ({ since: 0, gone: false }),
			later: (run: () => void) => run(),
			staying: () => undefined
		};
		for (let start = 0; start < 10; start++) {
			time += 31_000;
			await setup({ isStarting: () => true, storage, reload, now: () => time, leaving }).fail(
				missing('slow')
			);
		}
		expect(reload).toHaveBeenCalledTimes(1);
		// Another file each time, still a few minutes apart: no more than the cap.
		for (let start = 0; start < 10; start++) {
			time += 120_000;
			await setup({ isStarting: () => true, storage, reload, now: () => time, leaving }).fail(
				missing('other-' + start)
			);
		}
		expect(reload).toHaveBeenCalledTimes(MAX_START_RELOADS);
	});

	it('begins a new list once a start succeeds, and forgets the reload marked in history', () => {
		const storage = { ...memoryStorage(), removeItem: vi.fn() };
		const replaceState = vi.fn();
		vi.stubGlobal('window', { sessionStorage: storage });
		vi.stubGlobal('history', { state: { kept: 1, mybicoccaStartReload: 1 }, replaceState });
		try {
			markStarted();
			expect(storage.removeItem).toHaveBeenCalledWith('mybicocca:preload-reload-for');
			expect(replaceState).toHaveBeenCalledWith({ kept: 1 }, '');
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('reloads a start once for the files that fail together, the first named', async () => {
		const { start, reload } = starts();
		const one = start();
		await one.fail(missing('a'));
		await one.fail(missing('b'));
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('waits longer before each reload of a start in the cooldown', async () => {
		const { start, reload, waits } = starts();
		for (const file of ['a', 'b', 'c', 'd', 'e', 'f']) await start().fail(missing(file));
		expect(reload).toHaveBeenCalledTimes(MAX_START_RELOADS);
		expect(waits.filter((ms) => ms > 0)).toEqual(
			[1, 2, 3, 4, 5].map((n) => n * START_RELOAD_STEP_MS)
		);
	});

	it('gives a new version its own list of the code reloaded for, its start recovered', async () => {
		const { start, reload, storage } = starts();
		await start().fail(missing('a'));
		expect(storage.getItem('mybicocca:preload-reload-for')).toBe('http://127.0.0.1/_app/a.js');
		// Later, a lazy chunk of the old version gone: reloaded for the new one.
		let time = 200_000;
		await setup({ storage, now: () => time, reload }).fail();
		expect(reload).toHaveBeenCalledTimes(2);
		expect(storage.getItem('mybicocca:preload-reload-for')).toBe(NEW_VERSION);
		// The new version's start cut, the old list's code among it: reloaded all the same.
		time += 1000;
		const newStart = setup({
			storage,
			now: () => time,
			reload,
			isStarting: () => true,
			leaving: {
				leaving: () => ({ since: 0, gone: false }),
				later: (run) => run(),
				staying: () => undefined
			}
		});
		await newStart.fail(missing('a'));
		expect(reload).toHaveBeenCalledTimes(3);
	});

	it('does not reload a start again in the cooldown for code it cannot name', async () => {
		const { fail, reload } = setup({ isStarting: () => true });
		await fail();
		await fail(new TypeError('Importing a module script failed.'));
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('reloads once a new version is deployed', async () => {
		const { fail, reload } = setup();
		await fail();
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('leaves a chunk cut off by leaving the page alone', async () => {
		const { fail, reload, isStale } = setup({ isStale: () => Promise.resolve(false) });
		await fail();
		expect(isStale).toHaveBeenCalledTimes(1);
		expect(reload).not.toHaveBeenCalled();
	});

	it('does not reload when the version cannot be read', async () => {
		const { fail, reload } = setup({ isStale: () => Promise.reject(new Error('aborted')) });
		await fail();
		expect(reload).not.toHaveBeenCalled();
	});

	it('still reloads for a new version after a chunk failed for another reason', async () => {
		let stale = false;
		const { fail, reload } = setup({ isStale: () => Promise.resolve(stale) });
		await fail();
		stale = true;
		await fail();
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('does not reload while offline', async () => {
		const { fail, reload, isStale } = setup({ isOnline: () => false });
		await fail();
		expect(isStale).not.toHaveBeenCalled();
		expect(reload).not.toHaveBeenCalled();
	});

	it('suppresses repeated reloads within the cooldown window and allows recovery afterwards', async () => {
		let time = 100_000;
		const { fail, reload } = setup({ now: () => time, cooldownMs: 30_000 });
		await fail();
		expect(reload).toHaveBeenCalledTimes(1);

		time += 10_000;
		await fail();
		expect(reload).toHaveBeenCalledTimes(1);

		time += 25_000;
		await fail();
		expect(reload).toHaveBeenCalledTimes(2);
	});

	it('with storage blocked, never reloads by itself once started, whatever the server says', async () => {
		const denied = () => {
			throw new Error('denied');
		};
		const { fail, reload, isStale } = setup({ storage: { getItem: denied, setItem: denied } });
		await fail();
		await fail();
		expect(isStale).not.toHaveBeenCalled();
		expect(reload).not.toHaveBeenCalled();
	});

	it('stops listening once disposed', async () => {
		const { fail, reload, dispose } = setup();
		dispose();
		await fail();
		expect(reload).not.toHaveBeenCalled();
	});
});

describe('isCodeLoadError', () => {
	it('knows each browser’s words for code that did not load', () => {
		for (const message of [
			'Failed to fetch dynamically imported module: http://x/_app/a.js',
			'error loading dynamically imported module: http://x/_app/a.js',
			'Importing a module script failed.',
			"'text/html' is not a valid JavaScript MIME type.",
			"'text/html' is not a valid JavaScript MIME type for module script 'http://x/_app/a.js'.",
			'Unable to preload CSS for http://x/_app/a.css'
		])
			expect(isCodeLoadError(new TypeError(message))).toBe(true);
	});

	it('does not take an error of the code itself for one', () => {
		expect(
			isCodeLoadError(new TypeError("Cannot read properties of undefined (reading 'x')"))
		).toBe(false);
		expect(isCodeLoadError(undefined)).toBe(false);
	});
});

describe('failedCode', () => {
	it('names the code each browser says did not load', () => {
		expect(
			failedCode(new TypeError('Failed to fetch dynamically imported module: http://h/_app/a.js'))
		).toBe('http://h/_app/a.js');
		expect(failedCode(new Error('Unable to preload CSS for /_app/immutable/assets/b.css'))).toBe(
			'/_app/immutable/assets/b.css'
		);
		expect(failedCode(new TypeError('Importing a module script failed.'))).toBe('');
	});
});

describe('reloadUnlessLeaving', () => {
	it('reloads at once a page that is not leaving', () => {
		const reload = vi.fn();
		const { timers, options } = page();
		reloadUnlessLeaving(reload, options);
		expect(reload).toHaveBeenCalledTimes(1);
		expect(timers).toEqual([]);
	});

	it('runs a held reload only for a page still there once the leaving is over', () => {
		const reload = vi.fn();
		const { timers, options } = page({ since: 95_000, gone: false });
		reloadUnlessLeaving(reload, options);
		expect(timers.map((t) => t.ms)).toEqual([LEAVE_CAP_MS - 5_000]);
		timers[0].run();
		expect(reload).toHaveBeenCalledTimes(1);

		const gone = vi.fn();
		const left = page({ since: 95_000, gone: true });
		reloadUnlessLeaving(gone, left.options);
		left.timers[0].run();
		expect(gone).not.toHaveBeenCalled();
		// Shown again from the back-forward cache (app.html resets it), its timer runs the reload.
		Object.assign(left.leaving, { since: 0, gone: false });
		reloadUnlessLeaving(gone, left.options);
		expect(gone).toHaveBeenCalledTimes(1);
	});

	it('runs a held reload at a press or a key, once, and not for a page gone', () => {
		const reload = vi.fn();
		const { timers, options, input } = page({ since: 99_000, gone: false });
		reloadUnlessLeaving(reload, options);
		input();
		timers[0].run();
		expect(reload).toHaveBeenCalledTimes(1);

		const gone = vi.fn();
		const left = page({ since: 99_000, gone: true });
		reloadUnlessLeaving(gone, left.options);
		left.input();
		expect(gone).not.toHaveBeenCalled();
	});

	it('holds no longer than the cap', () => {
		const reload = vi.fn();
		const { timers, options } = page({ since: 100_000 - LEAVE_CAP_MS - 1, gone: false });
		reloadUnlessLeaving(reload, options);
		expect(reload).toHaveBeenCalledTimes(1);
		expect(timers).toEqual([]);
	});
});

/** The server's answer, and what it sets off, settled. */
const answered = async () => {
	for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('reloadIfStarting', () => {
	const base = {
		isOnline: () => true,
		now: () => 100_000,
		ask: () => Promise.resolve('there' as const)
	};

	it('holds the reload of a start that is being left', async () => {
		const reload = vi.fn();
		const { leaving, timers, options } = page({ since: 99_000, gone: false });
		const storage = memoryStorage();
		expect(
			reloadIfStarting({ ...base, storage, reload, isStarting: () => true, leaving: options })
		).toBe(true);
		await answered();
		expect(reload).not.toHaveBeenCalled();
		leaving.gone = true;
		timers[0].run();
		expect(reload).not.toHaveBeenCalled();
		// Nothing reloaded, nothing to wait out: a start that fails later is still recovered.
		expect(reloadIfStarting({ ...base, storage, reload, isStarting: () => true })).toBe(true);
	});

	it('reloads a start once within the cooldown', async () => {
		const reload = vi.fn();
		const options = { ...base, storage: memoryStorage(), reload, isStarting: () => true };
		expect(reloadIfStarting(options)).toBe(true);
		await answered();
		expect(reloadIfStarting(options)).toBe(false);
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('reloads a start again in the cooldown for code further on, as the error page names it', async () => {
		const reload = vi.fn();
		const { timers, options: leaving } = page();
		const options = { ...base, storage: memoryStorage(), reload, isStarting: () => true, leaving };
		expect(reloadIfStarting({ ...options, code: '/_app/a.js' })).toBe(true);
		// The same start's code failing while the server is asked: one question, one reload.
		expect(reloadIfStarting({ ...options, code: '/_app/c.js' })).toBe(false);
		await answered();
		expect(reloadIfStarting({ ...options, code: '/_app/a.js' })).toBe(false);
		expect(reloadIfStarting({ ...options, code: '/_app/b.js' })).toBe(true);
		// The second reload of the cooldown a step later than the first.
		expect(reload).toHaveBeenCalledTimes(1);
		expect(timers.map((t) => t.ms)).toEqual([START_RELOAD_STEP_MS]);
		timers[0].run();
		await answered();
		expect(reload).toHaveBeenCalledTimes(2);
		expect(reloadIfStarting({ ...options })).toBe(false);
	});

	it('leaves a started app, an offline one and one that cannot remember it alone', () => {
		const reload = vi.fn();
		const denied = () => {
			throw new Error('denied');
		};
		expect(
			reloadIfStarting({ ...base, storage: memoryStorage(), reload, isStarting: () => false })
		).toBe(false);
		expect(
			reloadIfStarting({
				...base,
				storage: memoryStorage(),
				reload,
				isStarting: () => true,
				isOnline: () => false
			})
		).toBe(false);
		expect(
			reloadIfStarting({
				...base,
				storage: { getItem: denied, setItem: denied },
				reload,
				isStarting: () => true
			})
		).toBe(false);
		expect(reload).not.toHaveBeenCalled();
	});
});

describe('claimAutoReload', () => {
	it('allows six reloads of its own in ten minutes, and the seventh only once the first is older', () => {
		const storage = memoryStorage();
		const history = entry();
		let time = 1_000_000;
		for (let n = 0; n < MAX_AUTO_RELOADS; n++)
			expect(claimAutoReload(storage, history, (time += 1000))).toBe(true);
		expect(claimAutoReload(storage, history, (time += 1000))).toBe(false);
		time += AUTO_RELOAD_WINDOW_MS - MAX_AUTO_RELOADS * 1000;
		expect(claimAutoReload(storage, history, time)).toBe(true);
	});

	it('counts in the history entry where storage is blocked, and in either when one is lost', () => {
		const denied = () => {
			throw new Error('denied');
		};
		const blocked = { getItem: denied, setItem: denied };
		const history = entry();
		for (let n = 0; n < MAX_AUTO_RELOADS; n++)
			expect(claimAutoReload(blocked, history, 1000 + n)).toBe(true);
		expect(claimAutoReload(blocked, history, 2000)).toBe(false);
		// Storage cleared (another script, a new list): the history entry still holds the count.
		const storage = memoryStorage();
		expect(claimAutoReload(storage, history, 3000)).toBe(false);
		// Nowhere to keep it: no reload.
		expect(claimAutoReload(blocked, null, 4000)).toBe(false);
	});

	it('keeps what else the history entry holds', () => {
		const history = entry();
		history.state = { 'sveltekit:metadata': { index: 3 } };
		claimAutoReload(memoryStorage(), history, 1000);
		expect(history.state).toMatchObject({
			'sveltekit:metadata': { index: 3 },
			mybicoccaAutoReloads: [1000]
		});
	});
});

describe('asking the server before a start reloads (iOS Safari sends no beforeunload)', () => {
	const answer = (status: number, type = 'text/javascript', body = '') =>
		Promise.resolve(new Response(body || null, { status, headers: { 'content-type': type } }));

	it('says whether the code is gone, there, or out of reach, past every cache', async () => {
		const asked: RequestInit[] = [];
		const get =
			(status: number, type?: string, body?: string) => (_url: string, init: RequestInit) => {
				asked.push(init);
				return answer(status, type, body);
			};
		const code = 'http://h/_app/immutable/chunks/a.js';
		expect(await askServer(code, '1', get(404))).toBe('gone');
		expect(await askServer(code, '1', get(410))).toBe('gone');
		// An older host's answer for a file it no longer has: its page, in the file's place.
		expect(await askServer(code, '1', get(200, 'text/html; charset=utf-8'))).toBe('gone');
		expect(await askServer(code, '1', get(200))).toBe('there');
		expect(await askServer(code, '1', get(200, 'text/css'))).toBe('there');
		expect(await askServer(code, '1', get(502))).toBe('unreachable');
		// What iOS Safari answers a page being left, at once, and a network that is gone: Load failed.
		expect(await askServer(code, '1', () => Promise.reject(new TypeError('Load failed')))).toBe(
			'unreachable'
		);
		expect(asked.every((init) => init.cache === 'no-store')).toBe(true);
	});

	it('fetches the page\u2019s code again once the server answers, or a reload meets the kept failure', async () => {
		// Safari 17.5 and 26.5 import a file that failed once from its failure, in the next page too.
		vi.stubGlobal('document', {
			querySelectorAll: () => [{ href: 'http://h/a.js' }, { href: 'http://h/b.js' }]
		});
		try {
			const asked: string[] = [];
			const from = (files: number | 'none') => (url: string, init: RequestInit) => {
				asked.push(`${url} ${init.cache ?? 'plain'}`);
				if (/[ab]\.js$/.test(url) && files === 'none')
					return Promise.reject(new TypeError('Load failed'));
				return answer(200, 'application/json', '{"version":"1"}');
			};
			expect(await askServer('', '1', from(200))).toBe('there');
			expect(asked).toEqual([
				'/_app/version.json no-store',
				'http://h/a.js plain',
				'http://h/b.js plain'
			]);
			// Left meanwhile, or the network gone again: no answer.
			expect(await askServer('', '1', from('none'))).toBe('unreachable');
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("asks past the browser's cache for a page's file or style sheet it holds a page in place of", async () => {
		// As an older host answers for a file it lacks, kept for a year: every load of that page failed.
		const [node, css] = ['http://h/_app/nodes/3.js', 'http://h/_app/assets/3.css'];
		const [other, extension] = ['http://h/other.js', 'chrome-extension://x/_app/a.css'];
		vi.stubGlobal('document', {
			querySelectorAll: () => [
				{ rel: 'modulepreload', href: node },
				{ rel: 'modulepreload', href: other },
				{ rel: 'stylesheet', href: css },
				{ rel: 'stylesheet', href: extension }
			]
		});
		vi.stubGlobal('location', { origin: 'http://h' });
		vi.stubGlobal('window', {});
		try {
			const past: string[] = [];
			const urls: string[] = [];
			let cut = true;
			// The host goes on sending the page; the first answer past the cache is cut.
			const get = (url: string, init: RequestInit) => {
				urls.push(url);
				if (init.cache !== 'reload') return answer(200, 'text/html', '<!doctype html>');
				past.push(url);
				return cut ? Promise.reject(new TypeError('Load failed')) : answer(200, 'text/html');
			};
			expect(await askServer(node, '1', get)).toBe('unreachable');
			expect(past.sort()).toEqual([css, node]);
			cut = false;
			// One answer for each, however often the start asks.
			for (let i = 0; i < 3; i++) expect(await askServer(node, '1', get)).toBe('gone');
			expect(past.sort()).toEqual([css, css, node, node]);
			expect(urls).not.toContain(extension);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('waits for an answer past the cache that another question already asked for', async () => {
		const node = 'http://h/_app/nodes/3.js';
		vi.stubGlobal('document', { querySelectorAll: () => [{ rel: 'modulepreload', href: node }] });
		vi.stubGlobal('location', { origin: 'http://h' });
		vi.stubGlobal('window', {});
		try {
			let past = 0;
			let arrive = () => undefined as void;
			const get = (_url: string, init: RequestInit) => {
				if (init.cache !== 'reload') return answer(200, 'text/html', '<!doctype html>');
				past++;
				return new Promise<Response>((done) => (arrive = () => done(new Response(''))));
			};
			const answered: string[] = [];
			const asking = ['first', 'second'].map((name) =>
				askServer(node, '1', get).then(() => answered.push(name))
			);
			await new Promise((done) => setTimeout(done, 20));
			expect(past).toBe(1);
			expect(answered).toEqual([]);
			arrive();
			await Promise.all(asking);
			expect(answered).toHaveLength(2);
			expect(past).toBe(1);
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("fetches a page's code past the cache at a press on Retry, then loads the page", async () => {
		// A start that has used up its reloads asks for nothing by itself: each press failed as the last.
		const node = 'http://h/_app/nodes/3.js';
		vi.stubGlobal('document', { querySelectorAll: () => [{ rel: 'modulepreload', href: node }] });
		vi.stubGlobal('location', { origin: 'http://h' });
		vi.stubGlobal('window', { __mybicoccaAskedPast: { [node]: Promise.resolve() } });
		vi.useFakeTimers();
		try {
			const did: string[] = [];
			const reload = () => void did.push('reload');
			const here = () => true;
			await retryCode(here, reload, (_url, init) => {
				did.push(init.cache ?? 'plain');
				return answer(200, init.cache === 'reload' ? 'text/javascript' : 'text/html');
			});
			expect(did).toEqual(['plain', 'reload', 'reload']);
			// The network gone: the page is loaded a second later, and after the limit where nothing answers.
			did.length = 0;
			const cut = () => Promise.reject(new TypeError('Load failed'));
			const failing = retryCode(here, reload, cut);
			await vi.advanceTimersByTimeAsync(RETRY_FAILED_MS - 1);
			expect(did).toEqual([]);
			await vi.advanceTimersByTimeAsync(1);
			await failing;
			expect(did).toEqual(['reload']);
			const waiting = retryCode(here, reload, () => new Promise(() => undefined));
			await vi.advanceTimersByTimeAsync(RETRY_LIMIT_MS - 1);
			expect(did).toHaveLength(1);
			await vi.advanceTimersByTimeAsync(1);
			await waiting;
			expect(did).toHaveLength(2);
			// Left meanwhile, for another page of the app or another site: that one stays.
			did.length = 0;
			let shown = true;
			let gone = false;
			const leaving = {
				leaving: () => ({ since: 0, gone }),
				staying: () => undefined
			};
			for (const leave of [() => (shown = false), () => (gone = true)]) {
				[shown, gone] = [true, false];
				const pressed = retryCode(() => shown, reload, cut, leaving);
				leave();
				await vi.advanceTimersByTimeAsync(LEAVE_CAP_MS * 2);
				await pressed;
			}
			expect(did).toEqual([]);
		} finally {
			vi.useRealTimers();
			vi.unstubAllGlobals();
		}
	});

	it('asks for the version when no file is named', async () => {
		const urls: string[] = [];
		const version = (served: string) => (url: string) => {
			urls.push(url);
			return answer(200, 'application/json', JSON.stringify({ version: served }));
		};
		expect(await askServer('', '1', version('1'))).toBe('there');
		expect(await askServer('', '1', version('2'))).toBe('gone');
		expect(await askServer('', '1', () => answer(200, 'text/html', '<!doctype html>'))).toBe(
			'unreachable'
		);
		expect(urls).toEqual(['/_app/version.json', '/_app/version.json']);
	});

	it('does not reload a start the server cannot be asked about: the page being left goes on', async () => {
		// iOS 17.5 and 26.5: the code cut as the student goes to another address, no beforeunload, the
		// request to the server failed at once; the reload had brought the page back (2 of 2 each).
		const reload = vi.fn();
		const { timers, options: held } = page();
		const options = {
			isOnline: () => true,
			now: () => 100_000,
			storage: memoryStorage(),
			reload,
			isStarting: () => true,
			leaving: { ...held, shown: () => false },
			ask: () => Promise.resolve('unreachable' as const)
		};
		expect(reloadIfStarting(options)).toBe(true);
		await answered();
		expect(reload).not.toHaveBeenCalled();
		// The page is no longer shown: none of the questions again is asked, nothing reloads.
		for (const timer of timers) timer.run();
		await answered();
		expect(reload).not.toHaveBeenCalled();
		// Nothing reloaded, nothing counted: a later failure the server answers is still recovered.
		expect(reloadIfStarting({ ...options, ask: () => Promise.resolve('gone' as const) })).toBe(
			true
		);
		await answered();
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('asks again after 2, 5 and 10 s while the page is shown, and reloads once an answer calls for it', async () => {
		const reload = vi.fn();
		const answers = ['unreachable', 'unreachable', 'there'] as const;
		let asked = 0;
		const { timers, options: held } = page();
		reloadIfStarting({
			isOnline: () => true,
			now: () => 100_000,
			storage: memoryStorage(),
			reload,
			isStarting: () => true,
			leaving: held,
			ask: () => Promise.resolve(answers[asked++] ?? 'there')
		});
		await answered();
		expect(timers.map((t) => t.ms)).toEqual(ASK_AGAIN_MS);
		expect(ASK_AGAIN_MS).toEqual([2000, 5000, 10_000]);
		timers[0]!.run();
		await answered();
		expect(reload).not.toHaveBeenCalled();
		timers[1]!.run();
		await answered();
		expect(asked).toBe(3);
		expect(reload).toHaveBeenCalledTimes(1);
		// Answered: the last question is not asked.
		timers[2]!.run();
		await answered();
		expect(asked).toBe(3);
	});

	it('asks again when the browser is online again, and stops asking once a person acts', async () => {
		const reload = vi.fn();
		let asked = 0;
		let online!: () => void;
		const { timers, options: held, input } = page();
		reloadIfStarting({
			isOnline: () => true,
			now: () => 100_000,
			storage: memoryStorage(),
			reload,
			isStarting: () => true,
			leaving: { ...held, online: (run: () => void) => void (online = run) },
			ask: () => (asked++, Promise.resolve('unreachable' as const))
		});
		await answered();
		online();
		await answered();
		expect(asked).toBe(2);
		// The error page's retry, a link, a key: the person's, no more questions of the app's own.
		input();
		for (const timer of timers) timer.run();
		await answered();
		expect(asked).toBe(2);
		expect(reload).not.toHaveBeenCalled();
	});

	it('waits for an answer on its way, and never reloads a page gone meanwhile', async () => {
		const reload = vi.fn();
		let reply!: (answer: 'there') => void;
		const { leaving, options: held } = page({ since: 0, gone: false });
		reloadIfStarting({
			isOnline: () => true,
			now: () => 100_000,
			storage: memoryStorage(),
			reload,
			isStarting: () => true,
			leaving: held,
			ask: () => new Promise((done) => (reply = done))
		});
		await answered();
		expect(reload).not.toHaveBeenCalled();
		leaving.gone = true;
		reply('there');
		await answered();
		expect(reload).not.toHaveBeenCalled();
	});

	it('reloads a starting app whose code is gone, and not one whose server is out of reach', async () => {
		const gone = setup({ isStarting: () => true, ask: () => Promise.resolve('gone') });
		await gone.fail();
		await answered();
		expect(gone.reload).toHaveBeenCalledTimes(1);
		const away = setup({ isStarting: () => true, ask: () => Promise.resolve('unreachable') });
		await away.fail();
		await answered();
		expect(away.reload).not.toHaveBeenCalled();
	});
});

describe('an answer that never comes', () => {
	it('counts the server out of reach after the limit', async () => {
		vi.useFakeTimers();
		try {
			const asking = askServer(
				'http://h/_app/a.js',
				'1',
				() => new Promise<Response>(() => undefined),
				500
			);
			await vi.advanceTimersByTimeAsync(501);
			expect(await asking).toBe('unreachable');
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('the asking, once it ends or the app starts', () => {
	it('hears a later failure after giving up, and asks again', async () => {
		const answers = ['unreachable', 'unreachable', 'unreachable', 'unreachable', 'gone'] as const;
		let asked = 0;
		const { timers, options } = page();
		const { fail, reload } = setup({
			isStarting: () => true,
			leaving: options,
			ask: () => Promise.resolve(answers[asked++] ?? 'gone')
		});
		await fail();
		await answered();
		for (const timer of timers.splice(0)) timer.run();
		await answered();
		expect(asked).toBe(4);
		expect(reload).not.toHaveBeenCalled();
		// The server back, the same start's code failing again: asked, and reloaded.
		await fail();
		await answered();
		expect(asked).toBe(5);
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('counts the server out of reach when the version never finishes arriving', async () => {
		vi.useFakeTimers();
		try {
			const endless = {
				status: 200,
				ok: true,
				headers: new Headers({ 'content-type': 'application/json' }),
				json: () => new Promise(() => undefined)
			} as unknown as Response;
			const asking = askServer('', '1', () => Promise.resolve(endless), 500);
			await vi.advanceTimersByTimeAsync(501);
			expect(await asking).toBe('unreachable');
		} finally {
			vi.useRealTimers();
		}
	});

	it('does not reload under the person an app that started while the server was asked', async () => {
		let starting = true;
		const reload = vi.fn();
		let reply!: (answer: 'there' | 'gone') => void;
		const options = {
			isOnline: () => true,
			now: () => 100_000,
			storage: memoryStorage(),
			reload,
			isStarting: () => starting,
			leaving: page().options,
			ask: () => new Promise<'there' | 'gone'>((done) => (reply = done))
		};
		reloadIfStarting(options);
		starting = false;
		reply('there');
		await answered();
		expect(reload).not.toHaveBeenCalled();
		// Code gone is another matter: the page started on it cannot go on.
		const gone = vi.fn();
		reloadIfStarting({ ...options, reload: gone, isStarting: () => true });
		reply('gone');
		await answered();
		expect(gone).toHaveBeenCalledTimes(1);
	});

	it('asks once for a start whose error page asked before Vite told of the same failure', async () => {
		let asked = 0;
		let reply!: (answer: 'there') => void;
		const { options } = page();
		const ask = () => (asked++, new Promise<'there'>((done) => (reply = done)));
		const { fail, reload } = setup({ isStarting: () => true, leaving: options, ask });
		reloadIfStarting({
			isOnline: () => true,
			now: () => 100_000,
			storage: memoryStorage(),
			reload,
			isStarting: () => true,
			leaving: options,
			ask
		});
		await fail();
		expect(asked).toBe(1);
		reply('there');
		await answered();
		expect(reload).toHaveBeenCalledTimes(1);
	});
});
