/*
 * A document that starts hidden makes no read or write until it is first shown (idb.ts, `unseen`): a
 * tab stopped in the background with a transaction open would keep every other tab's writes waiting.
 * Each test fails without the behaviour it is named for.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const load = async () => {
	vi.resetModules();
	return import('./idb.ts');
};

/** The page idb.ts loads into: its visibility as `looks` says, one reading after another, at `path`. */
function page(looks: () => 'hidden' | 'visible', path = '/login') {
	const doc = new EventTarget();
	Object.defineProperty(doc, 'visibilityState', { get: looks });
	vi.stubGlobal('document', doc);
	vi.stubGlobal('window', new EventTarget());
	vi.stubGlobal('location', { pathname: path });
	vi.stubGlobal('indexedDB', undefined);
	return doc;
}

/** Whether `promise` has settled after the timers and tasks queued so far ran. */
async function settled(promise: Promise<unknown>) {
	let done = false;
	void promise.then(
		() => (done = true),
		() => (done = true)
	);
	await new Promise((resolve) => setTimeout(resolve, 20));
	return done;
}

describe('a document that starts hidden', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('reads, writes and takes locks only once it is first shown', async () => {
		let state: 'hidden' | 'visible' = 'hidden';
		const doc = page(() => state);
		const idb = await load();
		const write = idb.idbPut('meta', 'x', 1);
		const read = idb.idbGet('meta', 'x');
		const locked = idb.inView();
		expect(await settled(write)).toBe(false);
		expect(await settled(read)).toBe(false);
		expect(await settled(locked)).toBe(false);
		state = 'visible';
		doc.dispatchEvent(new Event('visibilitychange'));
		await write;
		expect(await read).toBe(1);
		await locked;
	});

	it('is let go by pageshow or focus alone, as some browsers give a page prepared or restored', async () => {
		for (const [target, type] of [
			['window', 'pageshow'],
			['window', 'focus']
		] as const) {
			let state: 'hidden' | 'visible' = 'hidden';
			page(() => state);
			const idb = await load();
			const write = idb.idbPut('meta', 'x', 1);
			expect(await settled(write)).toBe(false);
			state = 'visible';
			(target === 'window' ? (window as unknown as EventTarget) : document).dispatchEvent(
				new Event(type)
			);
			expect(await settled(write)).toBe(true);
			vi.unstubAllGlobals();
		}
	});

	it('is let go by a press or a key even where the page still says it is hidden', async () => {
		for (const type of ['pointerdown', 'keydown']) {
			page(() => 'hidden');
			const idb = await load();
			const write = idb.idbPut('meta', 'x', 1);
			expect(await settled(write)).toBe(false);
			window.dispatchEvent(new Event(type));
			expect(await settled(write)).toBe(true);
			vi.unstubAllGlobals();
		}
	});

	it('stays held by a pageshow or focus while still hidden', async () => {
		page(() => 'hidden');
		const idb = await load();
		const write = idb.idbPut('meta', 'x', 1);
		window.dispatchEvent(new Event('pageshow'));
		window.dispatchEvent(new Event('focus'));
		expect(await settled(write)).toBe(false);
	});

	it('is let go at once where it was shown between the first look and the listener', async () => {
		let looks = 0;
		page(() => (looks++ === 0 ? 'hidden' : 'visible'));
		const idb = await load();
		expect(await settled(idb.idbPut('meta', 'x', 1))).toBe(true);
	});

	it('is not held where it starts in sight, nor on the sign-in page, which seals its tokens hidden', async () => {
		page(() => 'visible');
		expect(await settled((await load()).idbPut('meta', 'x', 1))).toBe(true);
		page(() => 'hidden', '/login/moodle-remote');
		expect(await settled((await load()).idbPut('meta', 'x', 1))).toBe(true);
	});
});
