import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchTaps, type TapWatch } from './tapWatch.ts';

let element: EventTarget;
let taps: TapWatch;

const tell = (type: string, pointerType = 'touch') =>
	element.dispatchEvent(Object.assign(new Event(type), { pointerType }));

/** Whether what waits now has been let go after `ms`. */
async function overAfter(ms: number) {
	const run = vi.fn();
	void taps.over().then(run);
	await vi.advanceTimersByTimeAsync(ms);
	return run.mock.calls.length === 1;
}

beforeEach(() => {
	vi.useFakeTimers();
	element = new EventTarget();
	taps = watchTaps(element);
});
afterEach(() => {
	taps.release();
	vi.useRealTimers();
});

describe('watchTaps', () => {
	it('waits for nothing without a finger', async () => {
		expect(await overAfter(0)).toBe(true);
		tell('pointerdown', 'mouse');
		expect(await overAfter(0)).toBe(true);
	});

	it('waits for a mouse where it is told to', async () => {
		const mouse = watchTaps(element, { mouse: true });
		const run = vi.fn();
		tell('pointerdown', 'mouse');
		void mouse.over().then(run);
		await vi.advanceTimersByTimeAsync(100);
		expect(run).not.toHaveBeenCalled();
		tell('click', 'mouse');
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledOnce();
		mouse.release();
	});

	it('says that a press is under way, until its click', async () => {
		expect(taps.pressing).toBe(false);
		tell('pointerdown');
		expect(taps.pressing).toBe(true);
		tell('pointerup');
		expect(taps.pressing).toBe(true);
		tell('click');
		expect(taps.pressing).toBe(false);
		await vi.advanceTimersByTimeAsync(0);
		tell('pointerdown');
		expect(taps.pressing).toBe(true);
	});

	it('waits past the lift, for the click', async () => {
		const run = vi.fn();
		tell('pointerdown');
		void taps.over().then(run);
		await vi.advanceTimersByTimeAsync(68);
		tell('pointerup');
		await vi.advanceTimersByTimeAsync(350);
		expect(run).not.toHaveBeenCalled();

		tell('click');
		expect(run).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledOnce();
		expect(await overAfter(0)).toBe(true);
	});

	it('lets go where the lift brings no click, and as the touch turns into a scroll', async () => {
		tell('pointerdown');
		tell('pointerup');
		expect(await overAfter(399)).toBe(false);
		expect(await overAfter(1)).toBe(true);

		tell('pointerdown');
		tell('pointercancel');
		expect(await overAfter(0)).toBe(true);
	});

	it('does not wait for long on a finger that rests', async () => {
		tell('pointerdown');
		expect(await overAfter(999)).toBe(false);
		expect(await overAfter(1)).toBe(true);
	});

	it('lets go of whoever waits as it is released, and hears nothing after', async () => {
		tell('pointerdown');
		const run = vi.fn();
		void taps.over().then(run);
		taps.release();
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledOnce();

		tell('pointerdown');
		expect(await overAfter(0)).toBe(true);
	});
});
