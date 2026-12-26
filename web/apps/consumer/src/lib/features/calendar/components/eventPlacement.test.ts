import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { followWhileOpen, notBeside, placeBeside, type Box } from './eventPlacement.ts';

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

	it('stay clear of what the system keeps of the window', () => {
		const view = { width: 1280, height: 800 };
		const system = { top: 24, bottom: 32 };
		// Low in the window, and at its very top.
		expect(placeBeside(card(300, 700), DETAILS, view, system)).toEqual({ x: 458, y: 340 });
		expect(placeBeside(card(300, 0), DETAILS, view, system)).toEqual({ x: 458, y: 32 });
		// Below the card there is room but for the system's edge: over it, inside.
		const narrow = { width: 500, height: 600 };
		expect(placeBeside(card(150, 80, 200), DETAILS, narrow).y).toBe(148);
		expect(placeBeside(card(150, 80, 200), DETAILS, narrow, system).y).toBe(80);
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

describe('event details placed by the browser', () => {
	afterEach(() => vi.unstubAllGlobals());

	/** Details 380 px wide as they start to open: drawn at 97% about their middle. */
	function opening(left: number, top: number, height: number) {
		const scale = 0.97;
		const width = 380;
		vi.stubGlobal(
			'DOMMatrixReadOnly',
			class {
				a = scale;
				d = scale;
				e = 0;
				f = 0;
			}
		);
		vi.stubGlobal('getComputedStyle', () => ({
			transform: `matrix(${scale}, 0, 0, ${scale}, 0, 0)`,
			transformOrigin: `${width / 2}px ${height / 2}px`,
			// The system keeps 24 px above and 32 below.
			getPropertyValue: (name: string) => (name === '--safe-top' ? '24px' : '32px')
		}));
		const inset = (size: number) => (size * (1 - scale)) / 2;
		return {
			offsetWidth: width,
			offsetHeight: height,
			getBoundingClientRect: () => ({
				left: left + inset(width),
				right: left + width - inset(width),
				top: top + inset(height),
				bottom: top + height - inset(height)
			})
		} as unknown as HTMLElement;
	}
	const at = (box: Box) => ({ getBoundingClientRect: () => box }) as unknown as Element;
	const misplaced = (top: number, source: Box) => {
		vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 420 });
		vi.stubGlobal('document', { documentElement: {} });
		return notBeside(opening(source.right + 8, top, 332), at(source));
	};

	it('are measured where they end up, not as they are drawn while they open', () => {
		// 388 px are free of the system: 56 + 332 is the last that fits, 5 px more were let through.
		expect(misplaced(56, card(100, 48))).toBe(false);
		for (const past of [1, 3, 5, 20])
			expect(misplaced(56 + past, card(100, 48 + past)), `${past} px past`).toBe(true);
		expect(misplaced(22, card(100, 14))).toBe(true);
	});

	it('are placed by hand away from their card, and left alone while it is out of the window', () => {
		expect(misplaced(40, card(100, 390, 150, 20))).toBe(true);
		// Of the week beside, to the left of the window.
		expect(misplaced(200, card(-400, 192))).toBe(false);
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
