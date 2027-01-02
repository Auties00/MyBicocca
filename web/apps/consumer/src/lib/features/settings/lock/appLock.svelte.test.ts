import { flushSync } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { midComputation } from '#lib/testing/midComputation.svelte.ts';

type Session = { loaded: boolean; accounts: string[]; storageInMemory: boolean };
const app = vi.hoisted(() => ({ session: {} as unknown }));
vi.mock('#lib/data/session.svelte.ts', () => ({
	get session() {
		return app.session;
	}
}));

const { AppLock } = await import('./appLock.svelte.ts');

const PIN = '2580';
const MINUTE = 60_000;

/** A tab's storage, or the browser's. */
function memory(): Storage {
	const kept = new Map<string, string>();
	return {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => void kept.set(key, value),
		removeItem: (key: string) => void kept.delete(key)
	} as unknown as Storage;
}

let page: { document: EventTarget & { visibilityState: string }; stop: () => void } | undefined;

/** Loads the app in the tab: the page there before is left first, as a reload leaves it. */
async function load(accounts: string[] = ['a'], storageInMemory = false) {
	leave();
	const state = $state({ loaded: true, accounts, storageInMemory });
	app.session = state;
	const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
	vi.stubGlobal('window', new EventTarget());
	vi.stubGlobal('document', document);
	const appLock = new AppLock();
	flushSync();
	page = { document, stop: appLock.watch() };
	return appLock;
}

function leave() {
	if (!page) return;
	window.dispatchEvent(new Event('pagehide'));
	page.document.visibilityState = 'hidden';
	page.document.dispatchEvent(new Event('visibilitychange'));
	page.stop();
	page = undefined;
}

beforeEach(async () => {
	vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
	vi.stubGlobal('localStorage', memory());
	vi.stubGlobal('sessionStorage', memory());
	await (await load()).enable(PIN, 5);
});

afterEach(() => {
	leave();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('tells of being locked at once, before any effect', async () => {
	const appLock = await load();
	const locked: boolean[] = [];
	appLock.onlock = () => locked.push(appLock.locked);
	appLock.lock();
	expect(locked).toEqual([true]);
});

it('stays open through a reload within the idle time, and locks after it', async () => {
	expect((await load()).locked).toBe(false);
	leave();
	vi.advanceTimersByTime(5 * MINUTE);
	expect((await load()).locked).toBe(true);
});

it('stays locked through reloads, until the PIN', async () => {
	leave();
	vi.advanceTimersByTime(5 * MINUTE);
	await load();
	expect((await load()).locked).toBe(true);
	const lock = await load();
	expect(lock.locked).toBe(true);
	expect(await lock.unlock(PIN)).toEqual({ ok: true });
	expect((await load()).locked).toBe(false);
});

it('stays locked through a reload right after being locked by hand', async () => {
	(await load()).lock();
	expect((await load()).locked).toBe(true);
});

it('stays locked through a reload after locking by itself, left open', async () => {
	const lock = await load();
	vi.advanceTimersByTime(6 * MINUTE);
	expect(lock.locked).toBe(true);
	expect((await load()).locked).toBe(true);
});

it('stays locked when the tab ends without a word', async () => {
	(await load()).lock();
	page?.stop();
	page = undefined;
	expect((await load()).locked).toBe(true);
});

it('goes with the last account signed out', async () => {
	const lock = await load();
	(app.session as Session).accounts = [];
	flushSync();
	expect(lock.enabled).toBe(false);
	expect((await load([])).enabled).toBe(false);
});

it('stays when no account is found because the storage is only in memory', async () => {
	await load([], true);
	flushSync();
	leave();
	vi.advanceTimersByTime(5 * MINUTE);
	const next = await load();
	flushSync();
	expect(next.enabled).toBe(true);
	expect(next.locked).toBe(true);
});

it('goes with a sign-out in a private window, whose storage is only in memory', async () => {
	const lock = await load(['a'], true);
	flushSync();
	lock.lock();
	(app.session as Session).accounts = [];
	flushSync();
	expect(lock.enabled).toBe(false);
	expect(lock.locked).toBe(false);
});

it('locks when an older page of the tab comes back from the cache after a lock', async () => {
	const older = await load();
	const show = window;
	const shown = Object.assign(new Event('pageshow'), { persisted: true });
	const cached = page!;
	window.dispatchEvent(new Event('pagehide'));
	page = undefined;
	(await load()).lock();
	page!.stop();
	page = undefined;
	show.dispatchEvent(shown);
	expect(older.locked).toBe(true);
	cached.stop();
});

it('locks on the first key after the computer slept, and when hidden then', async () => {
	const lock = await load();
	vi.setSystemTime(Date.now() + 120 * MINUTE);
	window.dispatchEvent(new Event('keydown'));
	expect(lock.locked).toBe(true);
	await lock.unlock(PIN);
	vi.setSystemTime(Date.now() + 120 * MINUTE);
	expect((await load()).locked).toBe(true);
});

it('locks when the clock was set back', async () => {
	await load();
	leave();
	vi.setSystemTime(Date.now() - 60 * MINUTE);
	expect((await load()).locked).toBe(true);
});

it('is locked by hand in every tab, until the PIN', async () => {
	const lock = await load();
	const used = sessionStorage.getItem('mybicocca:app-lock-active')!;
	window.dispatchEvent(
		Object.assign(new Event('storage'), { key: 'mybicocca:app-lock-now', newValue: '1' })
	);
	expect(lock.locked).toBe(true);
	await lock.unlock(PIN);
	// A tab asleep hears nothing: its last use, before the lock, no longer counts.
	vi.advanceTimersByTime(MINUTE);
	lock.lockEverywhere();
	page!.stop();
	page = undefined;
	sessionStorage.setItem('mybicocca:app-lock-active', used);
	const other = await load();
	expect(other.locked).toBe(true);
	vi.advanceTimersByTime(1000);
	await other.unlock(PIN);
	expect((await load()).locked).toBe(false);
});

it('follows a PIN changed in another tab', async () => {
	const lock = await load();
	await new AppLock().changePin(PIN, '1357');
	window.dispatchEvent(Object.assign(new Event('storage'), { key: 'mybicocca:app-lock' }));
	lock.setTimeout(10);
	const next = await load();
	expect(next.config?.timeout).toBe(10);
	expect(await next.unlock('1357')).toEqual({ ok: true });
});

it('with no idle time, stays open while used and locks once left', async () => {
	const lock = await load();
	lock.setTimeout(0);
	for (const type of ['keydown', 'pointerdown', 'wheel']) {
		vi.advanceTimersByTime(20_000);
		window.dispatchEvent(new Event(type));
		expect(lock.locked).toBe(false);
	}
	page!.document.visibilityState = 'hidden';
	page!.document.dispatchEvent(new Event('visibilitychange'));
	expect(lock.locked).toBe(true);
	expect((await load()).locked).toBe(true);
	await lock.unlock(PIN);
});

it('asks for the PIN once after a lock by hand with the clock ahead', async () => {
	const lock = await load();
	const now = Date.now();
	vi.setSystemTime(now + 60 * MINUTE);
	lock.lockEverywhere();
	vi.setSystemTime(now);
	const next = await load();
	expect(next.locked).toBe(true);
	await next.unlock(PIN);
	expect((await load()).locked).toBe(false);
});

it('stays locked through a reload after a key pressed while locked', async () => {
	const lock = await load();
	lock.lock();
	vi.advanceTimersByTime(10_000);
	window.dispatchEvent(new Event('keydown'));
	expect((await load()).locked).toBe(true);
});

it('locks at once when seen again after the idle time', async () => {
	const lock = await load();
	const { document } = page!;
	document.visibilityState = 'hidden';
	document.dispatchEvent(new Event('visibilitychange'));
	vi.advanceTimersByTime(6 * MINUTE);
	document.visibilityState = 'visible';
	document.dispatchEvent(new Event('visibilitychange'));
	expect(lock.locked).toBe(true);
});

it('locks as the page goes, also in the middle of a computation', async () => {
	const lock = await load();
	// The idle time is over, and no timer has looked yet.
	vi.setSystemTime(Date.now() + 6 * MINUTE);
	const { document } = page!;
	document.visibilityState = 'hidden';
	midComputation(() => document.dispatchEvent(new Event('visibilitychange')));
	expect(lock.locked).toBe(true);
});

/** What another tab wrote, as this one hears of it. */
const heard = (key: string | null) =>
	window.dispatchEvent(Object.assign(new Event('storage'), { key, newValue: null }));

it('opens when the PIN is turned off in another tab, or the storage cleared', async () => {
	for (const key of ['mybicocca:app-lock', null]) {
		const lock = await load();
		await lock.enable(PIN, 5);
		lock.lock();
		localStorage.removeItem('mybicocca:app-lock');
		heard(key);
		expect(lock.locked).toBe(false);
		expect(lock.enabled).toBe(false);
	}
});

it('counts the wrong PINs tried in another tab', async () => {
	const lock = await load();
	lock.lock();
	await new AppLock().unlock('0000');
	heard('mybicocca:app-lock-failures');
	expect(await lock.unlock('0000')).toMatchObject({ ok: false, attemptsLeft: 3 });
});

/** The browser puts the page in its cache, and shows it again. */
function cacheAndShow(meanwhile: () => void) {
	window.dispatchEvent(new Event('pagehide'));
	meanwhile();
	window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
}

it('opens with the PIN changed while the page was in the cache', async () => {
	const other = new AppLock();
	await other.changePin(PIN, '1357');
	const changed = localStorage.getItem('mybicocca:app-lock')!;
	await other.changePin('1357', PIN);
	const lock = await load();
	lock.lock();
	cacheAndShow(() => localStorage.setItem('mybicocca:app-lock', changed));
	expect(lock.locked).toBe(true);
	expect(await lock.unlock(PIN)).toMatchObject({ ok: false });
	expect(await lock.unlock('1357')).toEqual({ ok: true });
});

it('keeps a PIN the storage refused, locked, when back from the cache', async () => {
	const refused = () => {
		throw new DOMException('refused', 'SecurityError');
	};
	const none = { getItem: refused, setItem: refused, removeItem: refused };
	vi.stubGlobal('localStorage', none);
	vi.stubGlobal('sessionStorage', none);
	const lock = await load();
	await lock.enable(PIN, 5);
	lock.lock();
	cacheAndShow(() => {});
	expect(lock.enabled).toBe(true);
	expect(lock.locked).toBe(true);
});
