import { expect, it } from 'vitest';
import { tooltipAt, type Box } from './tooltipPlace.ts';

const room: Box = { left: 0, top: 0, right: 1032, bottom: 1286 };
const box = (left: number, top: number, width: number, height: number): Box => ({
	left,
	top,
	right: left + width,
	bottom: top + height
});
const over = (a: Box, at: { left: number; top: number }, w: number, h: number) =>
	at.left < a.right && at.left + w > a.left && at.top < a.bottom && at.top + h > a.top;

it('the iPad picture: placed with no size yet, the old sum puts the label over its own button', () => {
	// TooltipHost before: centred above, then held inside the room. With a width and height of 0 the
	// label's left edge lands on the button's middle and its top 8 px above the button: what the film of
	// ios-18.6-tablet-2 shows, the label then drawn at its real size over the button's upper half.
	const button = box(640, 421, 56, 56);
	const old = (w: number, h: number) => ({
		left: Math.min(Math.max((button.left + button.right) / 2 - w / 2, 8), room.right - w - 8),
		top: Math.min(Math.max(button.top - h - 8, 8), room.bottom - h - 8)
	});
	expect(old(0, 0)).toEqual({ left: 668, top: 413 });
	expect(over(button, old(0, 0), 190, 48)).toBe(true);
	// Now: no place at all until the label has its size, then above it, clear of it.
	expect(tooltipAt(button, 0, 0, room, 'top')).toBeUndefined();
	const at = tooltipAt(button, 190, 48, room, 'top')!;
	expect(at.side).toBe('top');
	expect(over(button, at, 190, 48)).toBe(false);
});

it('flips to the other side where the asked one has no room, then beside, never over the control', () => {
	// A button at the top of a dialog that is the room: no room above, below there is.
	const dialog = box(400, 600, 700, 900);
	const button = box(925, 612, 56, 56);
	expect(tooltipAt(button, 190, 48, dialog, 'top')?.side).toBe('bottom');
	// Room neither above nor below: beside it.
	const bar = box(400, 600, 1000, 80);
	expect(tooltipAt(button, 190, 48, bar, 'top')?.side).toBe('right');
	// No room anywhere clear of the control: not shown.
	expect(tooltipAt(button, 190, 48, box(900, 600, 100, 80), 'top')).toBeUndefined();
});

it('keeps a label inside its room across, as before', () => {
	const at = tooltipAt(box(990, 500, 40, 40), 190, 48, room, 'top')!;
	expect(at.left).toBe(room.right - 190 - 8);
	expect(at.side).toBe('top');
});

it('never stands over its control, whatever the room, the size or the side asked', () => {
	const sides = ['top', 'bottom', 'left', 'right'] as const;
	for (let i = 0; i < 2000; i++) {
		// A fixed sequence, the same on every run.
		const n = (k: number) => ((i * 7919 + k * 104729) % 1000) / 1000;
		const r = box(n(1) * 400, n(2) * 400, 80 + n(3) * 900, 60 + n(4) * 900);
		const a = box(
			r.left + n(5) * (r.right - r.left),
			r.top + n(6) * (r.bottom - r.top),
			20 + n(7) * 120,
			20 + n(8) * 80
		);
		const w = 40 + n(9) * 300;
		const h = 20 + n(10) * 60;
		const at = tooltipAt(a, w, h, r, sides[i % 4]);
		if (at) expect(over(a, at, w, h), JSON.stringify({ r, a, w, h, at })).toBe(false);
	}
});
