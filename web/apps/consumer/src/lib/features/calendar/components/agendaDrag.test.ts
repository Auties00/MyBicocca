import { beforeEach, describe, expect, it, vi } from 'vitest';
import { agendaDrag, type Sheet } from './agendaDrag.ts';

// The parser's library loads here: on a busy PC that took longer than a hook may (11.6 s).
new DOMParser().parseFromString('<body></body>', 'text/html');

/** The sheet's element, as far as the drag asks of it: a finger always lands on its list. */
class SheetElement extends EventTarget {
	setPointerCapture = vi.fn();
	closest = () => null;
}

let element: SheetElement;
let progress: number;
let dragging: boolean;

/** What the browser tells of the finger, at `y` px of the screen. */
const finger = (type: string, y = 0) =>
	element.dispatchEvent(Object.assign(new Event(type), { button: 0, pointerId: 1, clientY: y }));
/** A tap, and whether the row under it hears it. */
const tap = () => {
	finger('pointerdown', 300);
	finger('pointerup', 300);
	return element.dispatchEvent(new Event('click', { cancelable: true }));
};

beforeEach(() => {
	vi.stubGlobal('window', { visualViewport: null });
	vi.stubGlobal('document', new DOMParser().parseFromString('<body></body>', 'text/html'));
	element = new SheetElement();
	progress = 0;
	dragging = false;
	const sheet: Sheet = {
		progress: () => progress,
		travel: () => 200,
		move: (to) => (progress = to),
		dragging: (now) => (dragging = now),
		settle: (target) => (progress = target)
	};
	agendaDrag(element as unknown as HTMLElement, sheet);
});

describe('agendaDrag', () => {
	it('opens the sheet with the finger', () => {
		finger('pointerdown', 300);
		finger('pointermove', 280);
		finger('pointermove', 180);
		expect([progress, dragging]).toEqual([0.6, true]);
		finger('pointerup', 180);
		expect([progress, dragging]).toEqual([1, false]);
	});

	it('leaves the finger to the page where the agenda stands in it, and the next tap to the row', () => {
		document.documentElement.setAttribute('data-bars-unpinned', '');
		finger('pointerdown', 300);
		finger('pointermove', 280);
		finger('pointermove', 100);
		finger('pointercancel', 100);
		expect([progress, dragging]).toEqual([0, false]);
		expect(tap()).toBe(true);
	});

	it('leaves the finger to a page enlarged with two, and drags again once it no longer is', () => {
		document.documentElement.setAttribute('data-pinched', '');
		finger('pointerdown', 300);
		finger('pointermove', 280);
		finger('pointermove', 100);
		finger('pointerup', 100);
		expect([progress, dragging]).toEqual([0, false]);
		expect(tap()).toBe(true);
		document.documentElement.removeAttribute('data-pinched');
		finger('pointerdown', 300);
		finger('pointermove', 100);
		expect(progress).toBe(1);
	});

	it('takes no tap for the end of a drag that ended without a click', () => {
		finger('pointerdown', 300);
		finger('pointermove', 100);
		finger('pointercancel', 100);
		expect(progress).toBe(1);
		expect(tap()).toBe(true);
	});

	it.each(['pointerup', 'pointercancel'])(
		'takes no click of a keyboard for the end of a drag that had none (%s)',
		(end) => {
			finger('pointerdown', 300);
			finger('pointermove', 100);
			finger(end, 100);
			const click = new Event('click', { cancelable: true });
			Object.defineProperty(click, 'timeStamp', { value: click.timeStamp + 2000 });
			expect(element.dispatchEvent(click)).toBe(true);
		}
	);

	it('keeps the row under a drag shut', () => {
		finger('pointerdown', 300);
		finger('pointermove', 100);
		finger('pointerup', 100);
		expect(element.dispatchEvent(new Event('click', { cancelable: true }))).toBe(false);
	});
});
