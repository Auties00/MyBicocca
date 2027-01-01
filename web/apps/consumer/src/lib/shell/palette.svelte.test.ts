/* The palette's list under a press (palette.svelte.ts). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { registerPaletteProvider, searchPalette } from './palette.svelte.ts';

/** The page's window: there before the module is, which watches it from then on. */
const view = vi.hoisted(
	() => (globalThis.window = new EventTarget() as Window & typeof globalThis)
);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('puts no other rows under a finger: they come once the press has had its click', async () => {
	const row = { id: 'page:exams', title: 'Appelli', group: 'Servizi', score: 1 };
	const stop = registerPaletteProvider({ id: 'test', search: () => [row] });
	const come = vi.fn();
	view.dispatchEvent(new Event('pointerdown'));
	void searchPalette('app', new AbortController().signal).then(come);
	await vi.advanceTimersByTimeAsync(100);
	expect(come).not.toHaveBeenCalled();
	view.dispatchEvent(new Event('click'));
	await vi.advanceTimersByTimeAsync(0);
	expect(come).toHaveBeenCalledExactlyOnceWith([row]);
	stop();
});
