import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let page: EventTarget;
let press: (run: () => void, detail?: number) => void;

const pointer = (type: string, { pointerType = 'touch', isPrimary = true } = {}) =>
	page.dispatchEvent(Object.assign(new Event(type), { pointerType, isPrimary }));

beforeEach(async () => {
	vi.useFakeTimers();
	page = new EventTarget();
	vi.stubGlobal('window', page);
	vi.resetModules();
	const { afterPress, followPresses } = await import('./afterPress.ts');
	followPresses();
	press = (run, detail = 1) => afterPress({ detail } as MouseEvent, run);
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe('afterPress', () => {
	it('runs at once when no finger is down', () => {
		const run = vi.fn();
		press(run);
		expect(run).toHaveBeenCalledOnce();

		pointer('pointerdown', { pointerType: 'mouse' });
		press(run);
		expect(run).toHaveBeenCalledTimes(2);

		pointer('pointerdown');
		pointer('pointerup');
		press(run);
		expect(run).toHaveBeenCalledTimes(3);
	});

	it.each(['pointerup', 'pointercancel'])('waits for a late %s, and runs once', (end) => {
		const run = vi.fn();
		pointer('pointerdown');
		press(run);
		pointer('pointerup', { isPrimary: false });
		vi.advanceTimersByTime(28);
		expect(run).not.toHaveBeenCalled();

		pointer(end);
		// What closes an open menu answers the same event: the menu opens after it.
		expect(run).not.toHaveBeenCalled();
		vi.advanceTimersByTime(0);
		expect(run).toHaveBeenCalledOnce();
		pointer(end);
		vi.runAllTimers();
		expect(run).toHaveBeenCalledOnce();
	});

	it('does not wait for long where the end is never told, and not again', () => {
		const run = vi.fn();
		pointer('pointerdown');
		press(run);
		vi.advanceTimersByTime(300);
		expect(run).toHaveBeenCalledOnce();
		press(run);
		expect(run).toHaveBeenCalledTimes(2);
	});

	it('runs at once for the keyboard, whatever it was told of a finger', () => {
		const run = vi.fn();
		const waiting = vi.fn();
		pointer('pointerdown');
		press(waiting);
		press(run, 0);
		expect(run).toHaveBeenCalledOnce();
		vi.runAllTimers();
		expect(waiting).not.toHaveBeenCalled();
	});

	it('runs only the last of several that wait', () => {
		const [first, last] = [vi.fn(), vi.fn()];
		pointer('pointerdown');
		press(first);
		press(last);
		pointer('pointerup');
		vi.runAllTimers();
		expect(first).not.toHaveBeenCalled();
		expect(last).toHaveBeenCalledOnce();
	});
});
