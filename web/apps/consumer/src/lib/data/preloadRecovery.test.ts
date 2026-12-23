import { describe, expect, it, vi } from 'vitest';
import {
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

describe('reloadIfStarting', () => {
	const base = { isOnline: () => true, now: () => 100_000 };

	it('holds the reload of a start that is being left', () => {
		const reload = vi.fn();
		const { leaving, timers, options } = page({ since: 99_000, gone: false });
		const storage = memoryStorage();
		expect(
			reloadIfStarting({ ...base, storage, reload, isStarting: () => true, leaving: options })
		).toBe(true);
		expect(reload).not.toHaveBeenCalled();
		leaving.gone = true;
		timers[0].run();
		expect(reload).not.toHaveBeenCalled();
		// Nothing reloaded, nothing to wait out: a start that fails later is still recovered.
		expect(reloadIfStarting({ ...base, storage, reload, isStarting: () => true })).toBe(true);
	});

	it('reloads a start once within the cooldown', () => {
		const reload = vi.fn();
		const options = { ...base, storage: memoryStorage(), reload, isStarting: () => true };
		expect(reloadIfStarting(options)).toBe(true);
		expect(reloadIfStarting(options)).toBe(false);
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('reloads a start again in the cooldown for code further on, as the error page names it', () => {
		const reload = vi.fn();
		const { timers, options: leaving } = page();
		const options = { ...base, storage: memoryStorage(), reload, isStarting: () => true, leaving };
		expect(reloadIfStarting({ ...options, code: '/_app/a.js' })).toBe(true);
		expect(reloadIfStarting({ ...options, code: '/_app/a.js' })).toBe(false);
		expect(reloadIfStarting({ ...options, code: '/_app/b.js' })).toBe(true);
		// The second reload of the cooldown a step later than the first.
		expect(reload).toHaveBeenCalledTimes(1);
		expect(timers.map((t) => t.ms)).toEqual([START_RELOAD_STEP_MS]);
		timers[0].run();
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
