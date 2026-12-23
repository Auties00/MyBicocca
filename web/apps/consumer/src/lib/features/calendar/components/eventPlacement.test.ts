import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { followWhileOpen, placeBeside, type Box } from './eventPlacement.ts';

const DETAILS = { width: 380, height: 420 };
const card = (left: number, top: number, width = 150, height = 60): Box => ({
	left,
	top,
	right: left + width,
	bottom: top + height
});
/** Whether the details, at a corner, are whole in the window and on one side of the card. */
function besideAndInside(
	at: { x: number; y: number },
	c: Box,
	view: { width: number; height: number }
) {
	const d = { left: at.x, top: at.y, right: at.x + DETAILS.width, bottom: at.y + DETAILS.height };
	const inside = d.left >= 0 && d.top >= 0 && d.right <= view.width && d.bottom <= view.height;
	const overlap = (a0: number, a1: number, b0: number, b1: number) =>
		Math.min(a1, b1) > Math.max(a0, b0);
	const near = (gap: number) => Math.abs(gap) <= 24;
	const sideways =
		overlap(d.top, d.bottom, c.top, c.bottom) && (near(d.left - c.right) || near(c.left - d.right));
	const stacked =
		overlap(d.left, d.right, c.left, c.right) && (near(d.top - c.bottom) || near(c.top - d.bottom));
	return inside && (sideways || stacked);
}

describe('event details placed by hand', () => {
	it('go after the card, before it, below or above it, whole in the window', () => {
		const view = { width: 1280, height: 800 };
		expect(placeBeside(card(300, 200), DETAILS, view)).toEqual({ x: 458, y: 200 });
		// The last column: before the card.
		expect(placeBeside(card(1100, 200), DETAILS, view)).toEqual({ x: 712, y: 200 });
		// Low in the window: as high as the window lets them, still beside the card.
		const low = card(300, 700);
		expect(besideAndInside(placeBeside(low, DETAILS, view), low, view)).toBe(true);
		// Narrow: neither side has room, below the card.
		const narrow = { width: 500, height: 900 };
		const middle = card(150, 100, 200);
		expect(placeBeside(middle, DETAILS, narrow)).toEqual({ x: 112, y: 168 });
	});

	it('stay beside their card as the window narrows and the card moves (placed again)', () => {
		// The reviewer's case: Firefox, the window 140 px narrower, the card in the last column.
		const before = { width: 1280, height: 800 };
		const after = { width: 1140, height: 800 };
		const c = card(900, 240);
		expect(besideAndInside(placeBeside(c, DETAILS, before), c, before)).toBe(true);
		const moved = card(760, 240);
		expect(besideAndInside(placeBeside(moved, DETAILS, after), moved, after)).toBe(true);
		// Edge at 560 px high, last column: whole in the window.
		const short = { width: 1280, height: 560 };
		const lastColumn = card(1100, 300);
		const at = placeBeside(lastColumn, DETAILS, short);
		expect(at.y + DETAILS.height).toBeLessThanOrEqual(short.height);
		expect(besideAndInside(at, lastColumn, short)).toBe(true);
	});

	it('keep their left edge in a window narrower than they are', () => {
		expect(placeBeside(card(10, 10, 100, 40), DETAILS, { width: 300, height: 300 }).x).toBe(8);
	});
});

describe('following the card while open', () => {
	function fakes() {
		const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
		const target = (prefix: string) => ({
			addEventListener: (type: string, run: EventListenerOrEventListenerObject) => {
				const key = `${prefix}:${type}`;
				if (!listeners.has(key)) listeners.set(key, new Set());
				listeners.get(key)!.add(run);
			},
			removeEventListener: (type: string, run: EventListenerOrEventListenerObject) =>
				void listeners.get(`${prefix}:${type}`)?.delete(run)
		});
		const frames = new Map<number, () => void>();
		let next = 0;
		const fire = (key: string) =>
			listeners
				.get(key)
				?.forEach((run) => (typeof run === 'function' ? run(new Event('x')) : undefined));
		return {
			listeners,
			fire,
			frames,
			options: {
				document: target('document'),
				window: target('window'),
				frame: (run: () => void) => (frames.set(++next, run), next),
				cancel: (id: number) => void frames.delete(id)
			},
			runFrames: () => {
				const due = [...frames.values()];
				frames.clear();
				due.forEach((run) => run());
			}
		};
	}

	it('places again after a scroll anywhere and after a resize, once a frame', () => {
		const f = fakes();
		let placed = 0;
		const stop = followWhileOpen(() => placed++, f.options);
		f.fire('document:scroll');
		f.fire('document:scroll');
		f.fire('window:resize');
		expect(placed).toBe(0);
		f.runFrames();
		expect(placed).toBe(1);
		f.fire('window:resize');
		f.runFrames();
		expect(placed).toBe(2);
		stop();
	});

	it('listens no more once closed, a pending frame dropped', () => {
		const f = fakes();
		let placed = 0;
		const stop = followWhileOpen(() => placed++, f.options);
		f.fire('document:scroll');
		stop();
		f.runFrames();
		f.fire('document:scroll');
		f.fire('window:resize');
		f.runFrames();
		expect(placed).toBe(0);
		expect([...f.listeners.values()].every((set) => set.size === 0)).toBe(true);
	});
});

describe('the details component', () => {
	it('follows while open, placed by hand: followWhileOpen returned from an effect', () => {
		const source = readFileSync(new URL('./EventPopover.svelte', import.meta.url), 'utf8');
		// The effect's cleanup is followWhileOpen's stop: the listeners go when the details close.
		expect(source).toMatch(
			/\$effect\(\(\) => \{\s*const id = event \? eventId : null;\s*const open = surface;\s*if \(!id \|\| !manual \|\| !open\) return;\s*return followWhileOpen\(/
		);
	});
});
