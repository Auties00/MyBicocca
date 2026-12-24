import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('#lib/data/session.svelte.ts', () => ({ session: { loaded: true, accounts: ['a'] } }));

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
async function load() {
	leave();
	const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
	vi.stubGlobal('window', new EventTarget());
	vi.stubGlobal('document', document);
	vi.resetModules();
	const { appLock } = await import('./appLock.svelte.ts');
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
