import { expect, it, vi } from 'vitest';
import { onDrag } from './onDrag.ts';

function pane() {
	const element = new EventTarget();
	const run = vi.fn();
	const stop = onDrag(element as HTMLElement, run);
	const touch = (type: string, clientX: number, clientY: number) =>
		element.dispatchEvent(Object.assign(new Event(type), { touches: [{ clientX, clientY }] }));
	return { run, stop, touch };
}

it('takes the tremor of a tap for no drag', () => {
	// iOS 26.5 on its side: a tap at 478,49 whose click came at 482,53.
	const { run, touch } = pane();
	touch('touchstart', 478, 49);
	touch('touchmove', 479, 50);
	touch('touchmove', 482, 53);
	expect(run).not.toHaveBeenCalled();
});

it('tells a drag, up as well as down, by the way from where the finger came down', () => {
	const { run, touch } = pane();
	touch('touchstart', 100, 200);
	for (const y of [196, 193, 191]) touch('touchmove', 100, y);
	expect(run).not.toHaveBeenCalled();
	touch('touchmove', 100, 189);
	expect(run).toHaveBeenCalledOnce();
});

it('counts each touch from its own start', () => {
	const { run, touch } = pane();
	touch('touchstart', 100, 200);
	touch('touchmove', 100, 194);
	touch('touchstart', 100, 100);
	touch('touchmove', 100, 94);
	expect(run).not.toHaveBeenCalled();
});

it('stops listening', () => {
	const { run, stop, touch } = pane();
	stop();
	touch('touchstart', 0, 0);
	touch('touchmove', 0, 60);
	expect(run).not.toHaveBeenCalled();
});
