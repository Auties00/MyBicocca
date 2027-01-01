import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ownPress } from './ownPress.ts';

/** The page's window: there before the module is, which watches it from then on. */
const view = vi.hoisted(
	() => (globalThis.window = new EventTarget() as Window & typeof globalThis)
);
const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const tell = (type: string) => view.dispatchEvent(new Event(type));

/** A button that comes now, and what it hears. */
function comes() {
	const button = new EventTarget() as HTMLElement;
	const heard = vi.fn();
	ownPress(button);
	button.addEventListener('click', heard);
	/** As in a browser, the window is told of the click before the button. */
	const click = (detail = 1) => {
		tell('click');
		button.dispatchEvent(Object.assign(new Event('click', { cancelable: true }), { detail }));
	};
	return { heard, click };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(async () => {
	tell('pointercancel');
	await after(0);
	vi.useRealTimers();
});

it.each([60, 5000])('does not hear a press of %i ms that began before it came', async (held) => {
	tell('pointerdown');
	const { heard, click } = comes();
	await after(held);
	tell('pointerup');
	await after(300);
	click();
	expect(heard).not.toHaveBeenCalled();
});

it('hears the next press', async () => {
	tell('pointerdown');
	const { heard, click } = comes();
	tell('pointerup');
	click();
	tell('pointerdown');
	tell('pointerup');
	click();
	expect(heard).toHaveBeenCalledOnce();
});

it('come by a tap, hears the next one', async () => {
	tell('pointerdown');
	tell('pointerup');
	tell('click');
	const { heard, click } = comes();
	await after(100);
	tell('pointerdown');
	tell('pointerup');
	click();
	expect(heard).toHaveBeenCalledOnce();
});

it('hears the keyboard though a press is under way', () => {
	tell('pointerdown');
	const { heard, click } = comes();
	click(0);
	expect(heard).toHaveBeenCalledOnce();
});

it('hears a screen reader, which clicks without a press, once the one before is over', async () => {
	tell('pointerdown');
	const { heard, click } = comes();
	tell('pointerup');
	await after(400);
	click();
	expect(heard).toHaveBeenCalledOnce();
});

it('hears everything where nothing was pressed as it came', () => {
	const { heard, click } = comes();
	tell('pointerdown');
	tell('pointerup');
	click();
	expect(heard).toHaveBeenCalledOnce();
});
