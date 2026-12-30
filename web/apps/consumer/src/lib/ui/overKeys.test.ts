import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { overKeys } from './overKeys.ts';

// Places as Safari 26.5 gives them, from the top of what is in sight. Node lays nothing out: every box is
// the test's, and the bar's moves with its `transform`, as in a browser.
new DOMParser().parseFromString('<body></body>', 'text/html');

const motion = vi.hoisted(() => ({ current: true }));
vi.mock('./media.ts', () => ({ reducedMotion: motion }));
vi.mock('./platform.ts', () => ({
	isTypingTarget: (target: { typing?: boolean } | null) => target?.typing === true
}));
const news = vi.hoisted(() => new Set<() => void>());
vi.mock('./viewport.ts', () => ({
	KEYBOARD_OCCLUSION_THRESHOLD_PX: 140,
	onViewportChange: (listener: () => void) => {
		news.add(listener);
		return () => news.delete(listener);
	},
	pinchScale: () => 1,
	visiblePart: () => ({ height: seen.height, offsetTop: 0, pageTop: 0 })
}));

const seen = { height: 645 };
let active: unknown;
let safari26 = true;
let listeners: Map<string, (event: unknown) => void>;

type Box = { top: number; bottom: number };
const element = (box: Box, more: object = {}) =>
	Object.assign(document.createElement('div'), {
		getBoundingClientRect: () => box as DOMRect,
		closest: () => null,
		contains: () => false,
		...more
	});

const raisedBy = (transform: string) =>
	0 - Number(/^translateY\((-?[\d.]+)px\)$/.exec(transform)?.[1] ?? 0);

/** The quiz's row, `bottom` its lower edge: the page's moves in it, and over them the notice, if any. */
function row(bottom: number, notice: boolean) {
	const style = { transform: '' };
	const rise = () => raisedBy(style.transform);
	/** How far the page has moved the row since, downwards. */
	let slid = 0;
	const slide = (by: number) => void (slid = by);
	const box = (top: number, end: number) => () =>
		({ top: top + slid - rise(), bottom: end + slid - rise() }) as DOMRect;
	const button = (end: number) => ({
		offsetHeight: 36,
		getBoundingClientRect: box(end - 36, end)
	});
	const runs: { way: string; how: KeyframeAnimationOptions; currentTime: number }[] = [];
	const avanti = button(bottom - 10);
	const riprova = button(bottom - 64);
	const strip = { querySelectorAll: () => [riprova] };
	/** Saved again: the notice goes, and the row is as high as without it. */
	const saved = () => void (notice = false);
	const bar = {
		style,
		contains: () => false,
		getBoundingClientRect: () => box(bottom - (notice ? 117 : 65), bottom)(),
		querySelector: () => (notice ? strip : null),
		querySelectorAll: () => (notice ? [riprova, avanti] : [avanti]),
		toggleAttribute: () => true,
		animate: ([a, b]: Keyframe[], how: KeyframeAnimationOptions) => {
			const run = {
				way: `${a.transform} > ${b.transform}`,
				how,
				currentTime: 0,
				playState: 'running'
			};
			setTimeout(() => (run.playState = 'finished'), Number(how.duration));
			return (runs.push(run), run);
		}
	};
	const stop = overKeys(bar as unknown as HTMLElement);
	return { rise, runs, saved, slide, stop };
}

const typeIn = (bottom: number) =>
	(active = element({ top: bottom - 44, bottom }, { typing: true }));
const settle = () => {
	news.forEach((run) => run());
	vi.advanceTimersByTime(200);
};
const keyboard = (height: number) => {
	seen.height = height;
	settle();
};

beforeEach(() => {
	vi.useFakeTimers();
	listeners = new Map();
	const document = new DOMParser().parseFromString('<body></body>', 'text/html');
	document.addEventListener = ((kind: string, run: (event: unknown) => void) =>
		listeners.set(kind, run)) as typeof document.addEventListener;
	Object.defineProperty(document, 'activeElement', { configurable: true, get: () => active });
	vi.stubGlobal('document', document);
	vi.stubGlobal('HTMLElement', Object);
	vi.stubGlobal('window', {
		innerWidth: 390,
		scrollY: 0,
		addEventListener: (kind: string, run: (event: unknown) => void) => listeners.set(kind, run)
	});
	vi.stubGlobal('CSS', { supports: () => safari26 });
	// A browser answers with the matrix, not with what was written.
	vi.stubGlobal('getComputedStyle', ({ style }: { style: { transform: string } }) => ({
		position: 'sticky',
		transform: style.transform ? `matrix(1, 0, 0, 1, 0, ${-raisedBy(style.transform)})` : 'none'
	}));
	vi.stubGlobal(
		'ResizeObserver',
		class {
			observe() {}
			disconnect() {}
		}
	);
	news.clear();
	seen.height = 645;
	active = null;
	safari26 = true;
	motion.current = true;
});

afterEach(() => vi.useRealTimers());

describe('overKeys', () => {
	it('raises the quiz’s row until its buttons are 18 px over the end of what is in sight', () => {
		// iPhone 17e, a one-line answer: 375 px in sight, the field ends at 210, "Avanti" at 471.
		const { rise } = row(481, false);
		settle();
		expect(rise()).toBe(0);
		typeIn(210);
		keyboard(375);
		expect(471 - rise()).toBe(375 - 18);
	});

	it('goes back as the keyboard closes', () => {
		const { rise } = row(481, false);
		settle();
		typeIn(210);
		keyboard(375);
		active = document.body;
		keyboard(645);
		expect(rise()).toBe(0);
	});

	it('raises only the notice where the row has no room, and nothing where that has none', () => {
		const { rise } = row(481, true);
		settle();
		// Whole, the row's top edge would be at 250; for "Riprova" alone it is at 304.
		typeIn(270);
		keyboard(375);
		expect(417 - rise()).toBe(375 - 18);
		const other = row(481, true);
		settle();
		typeIn(300);
		settle();
		expect(other.rise()).toBe(0);
	});

	it('stays down from one field to the next once there was no room, until the keyboard closes', () => {
		const { rise } = row(481, false);
		settle();
		typeIn(330);
		keyboard(375);
		expect(rise()).toBe(0);
		typeIn(150);
		settle();
		expect(rise()).toBe(0);
		keyboard(645);
		keyboard(375);
		expect(471 - rise()).toBe(357);
	});

	it('goes only down from gap to gap with a notice too, and may rise again as the notice goes', () => {
		const { rise, saved } = row(481, true);
		settle();
		const rises = [200, 270, 200, 270, 200].map((bottom, turn) => {
			typeIn(bottom);
			if (turn) settle();
			else keyboard(375);
			return rise();
		});
		expect(rises).toEqual([114, 60, 60, 60, 60]);
		saved();
		settle();
		expect(rise()).toBe(114);
	});

	it('does not move at all from gap to gap once "Riprova" is free by itself', () => {
		const { rise } = row(481, true);
		settle();
		typeIn(320);
		keyboard(440);
		const rises = [300, 320, 300].map((bottom) => (typeIn(bottom), settle(), rise()));
		expect(rises).toEqual([0, 0, 0]);
	});

	it('gives way to a field that grows with its text', () => {
		const { rise } = row(481, false);
		settle();
		const field = typeIn(290);
		keyboard(375);
		expect(rise()).toBe(114);
		field.getBoundingClientRect = () => ({ top: 246, bottom: 338 }) as DOMRect;
		listeners.get('input')?.({});
		vi.advanceTimersByTime(200);
		expect(416 - rise()).toBeGreaterThanOrEqual(338);
	});

	it('stays as it is while the field is scrolled out of sight', () => {
		const { rise } = row(481, false);
		settle();
		const field = typeIn(210);
		keyboard(375);
		field.getBoundingClientRect = () => ({ top: 380, bottom: 424 }) as DOMRect;
		settle();
		expect(rise()).toBe(114);
		field.getBoundingClientRect = () => ({ top: 166, bottom: 210 }) as DOMRect;
		settle();
		expect(rise()).toBe(114);
	});

	it('never moves under a finger', () => {
		const { rise } = row(481, false);
		settle();
		typeIn(210);
		listeners.get('touchstart')?.({ touches: [{}] });
		keyboard(375);
		expect(rise()).toBe(0);
		listeners.get('touchend')?.({ touches: [] });
		vi.advanceTimersByTime(200);
		expect(rise()).toBe(114);
	});

	it('stays while the focus goes from one field to the next, and goes down as soon as it has left them', () => {
		const { rise } = row(481, false);
		settle();
		typeIn(210);
		keyboard(375);
		expect(rise()).toBe(114);
		active = document.body;
		listeners.get('focusout')?.({});
		vi.advanceTimersByTime(140);
		expect(rise()).toBe(114);
		typeIn(250);
		listeners.get('focusin')?.({});
		vi.advanceTimersByTime(200);
		expect(rise()).toBe(114);
		// Safari still gives the height it has with the keyboard.
		active = document.body;
		listeners.get('focusout')?.({});
		vi.advanceTimersByTime(140);
		expect(rise()).toBe(114);
		vi.advanceTimersByTime(20);
		expect(rise()).toBe(0);
	});

	it('keeps its place on the screen at once where Safari moves the page to the next gap', () => {
		const { rise, slide } = row(481, false);
		settle();
		typeIn(210);
		keyboard(375);
		expect(rise()).toBe(114);
		slide(-56);
		listeners.get('scroll')?.({});
		expect(rise()).toBe(58);
		vi.advanceTimersByTime(600);
		slide(0);
		listeners.get('scroll')?.({});
		expect(rise()).toBe(114);
	});

	it('goes against Safari’s slide to the next gap on the same curve, and nothing cuts it short', () => {
		motion.current = false;
		const { rise, runs, slide } = row(481, false);
		settle();
		typeIn(210);
		keyboard(375);
		vi.advanceTimersByTime(500);
		slide(-56);
		listeners.get('scroll')?.({});
		listeners.get('focusin')?.({});
		vi.advanceTimersByTime(600);
		expect(runs.map(({ way }) => way)).toEqual([
			'translateY(0px) > translateY(-114px)',
			'translateY(-114px) > translateY(-58px)'
		]);
		expect(runs[1]).toMatchObject({
			how: { duration: 250, easing: 'ease-in-out' },
			currentTime: 12
		});
		expect(rise()).toBe(58);
	});

	it('goes against that slide with reduced motion too, and rises at once there', () => {
		const { runs, slide } = row(481, false);
		settle();
		typeIn(210);
		keyboard(375);
		slide(-56);
		listeners.get('scroll')?.({});
		vi.advanceTimersByTime(600);
		expect(runs.map(({ way }) => way)).toEqual(['translateY(-114px) > translateY(-58px)']);
	});

	it('judges the room only once the page stands still', () => {
		const { rise } = row(481, false);
		settle();
		typeIn(210);
		keyboard(375);
		// Halfway of a slide the field is too near the row.
		typeIn(300);
		listeners.get('scroll')?.({});
		typeIn(210);
		listeners.get('scroll')?.({});
		vi.advanceTimersByTime(200);
		expect(rise()).toBe(114);
	});

	it('goes along with the page under a finger, and rises again after it', () => {
		const { rise, slide } = row(481, false);
		settle();
		typeIn(210);
		keyboard(375);
		listeners.get('touchstart')?.({ touches: [{}] });
		slide(140);
		listeners.get('scroll')?.({});
		listeners.get('touchend')?.({ touches: [] });
		// The page still runs on after the finger.
		slide(160);
		listeners.get('scroll')?.({});
		expect(rise()).toBe(114);
		// No room over a field that is half behind the keyboard.
		typeIn(380);
		vi.advanceTimersByTime(200);
		expect(rise()).toBe(0);
		listeners.get('touchstart')?.({ touches: [{}] });
		slide(0);
		listeners.get('scroll')?.({});
		typeIn(210);
		listeners.get('touchend')?.({ touches: [] });
		vi.advanceTimersByTime(200);
		expect(rise()).toBe(114);
	});

	it('leaves every other browser alone', () => {
		safari26 = false;
		const { rise } = row(481, false);
		typeIn(210);
		keyboard(375);
		expect(rise()).toBe(0);
	});
});
