import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { steadily, steady } from './steady.svelte.ts';

/** The page's window: there before the module is, which watches it from then on. */
const view = vi.hoisted(
	() => (globalThis.window = new EventTarget() as Window & typeof globalThis)
);
const tell = (type: string, pointerType = 'touch') =>
	view.dispatchEvent(Object.assign(new Event(type), { pointerType }));
const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(async () => {
	tell('pointercancel');
	await after(0);
	vi.useRealTimers();
});

describe('steadily', () => {
	it('shows at once while nothing is pressed', () => {
		const show = vi.fn();
		steadily(show).tell(1);
		expect(show).toHaveBeenCalledExactlyOnceWith(1);
	});

	it.each(['touch', 'mouse', 'pen'])(
		'shows nothing between a press and its click, then the last alone (%s)',
		async (pointer) => {
			const show = vi.fn();
			const row = steadily(show);
			tell('pointerdown', pointer);
			row.tell('comes');
			await after(60);
			tell('pointerup', pointer);
			row.tell('goes');
			await after(40);
			expect(show).not.toHaveBeenCalled();
			tell('click', pointer);
			expect(show).not.toHaveBeenCalled();
			await after(0);
			expect(show).toHaveBeenCalledExactlyOnceWith('goes');
		}
	);

	it('shows at once what the click itself asks for, and nothing older after it', async () => {
		const show = vi.fn();
		const row = steadily(show);
		view.addEventListener('click', () => row.tell('asked for'), { once: true });
		tell('pointerdown');
		row.tell('older');
		tell('pointerup');
		tell('click');
		expect(show).toHaveBeenCalledExactlyOnceWith('asked for');
		await after(2000);
		expect(show).toHaveBeenCalledOnce();
	});

	it('waits for no finger that scrolls, nor for one that rests longer than a second', async () => {
		const show = vi.fn();
		const row = steadily(show);
		tell('pointerdown');
		tell('pointercancel');
		row.tell('while it scrolls');
		expect(show).toHaveBeenLastCalledWith('while it scrolls');
		await after(0);
		tell('pointerdown');
		row.tell('while it rests');
		await after(1000);
		expect(show).toHaveBeenLastCalledWith('while it rests');
	});

	it('forgets one that waits', async () => {
		const show = vi.fn();
		const row = steadily(show);
		tell('pointerdown');
		row.tell(1);
		row.drop();
		await after(2000);
		expect(show).not.toHaveBeenCalled();
	});
});

it('keeps a row of a component as it is under a press, both as it comes and as it goes', async () => {
	let failed = $state(false);
	let row!: { readonly current: boolean };
	const stop = $effect.root(() => {
		row = steady(() => failed);
	});
	flushSync();
	for (const now of [true, false]) {
		tell('pointerdown');
		failed = now;
		flushSync();
		await after(80);
		tell('pointerup');
		await after(40);
		expect(row.current).toBe(!now);
		tell('click');
		await after(0);
		expect(row.current).toBe(now);
	}
	failed = true;
	flushSync();
	expect(row.current).toBe(true);
	stop();
});
