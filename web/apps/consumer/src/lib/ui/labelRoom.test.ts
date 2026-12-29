import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	iconPlace,
	labelFits,
	labelFitsBeside,
	labelReaches,
	moved,
	placeByBar
} from './labelRoom.ts';

/** The button on a phone 393 px wide: 52 px high, 16 px from the edge, its label 128 px long. */
let button: { top: number; right: number; height: number; label: number; icon: number };
let shown: { folded: boolean; scale: number; position: string };
const page = { clientWidth: 393, clientHeight: 700 };
let bar: { right: number; height: number } | undefined;
let unpinned: boolean;

const rect = (left: number, top: number, width: number, height: number) => ({
	left,
	top,
	width,
	height,
	right: left + width,
	bottom: top + height
});

vi.mock('./shellBars.ts', () => ({
	shellBars: () => ({
		tabs: bar && { getBoundingClientRect: () => rect(0, 0, bar!.right, bar!.height) }
	}),
	barsUnpinned: () => unpinned,
	barsTake: () => 56 + (bar ? bar.height + 10 : 0)
}));

function fab(): HTMLElement {
	const { top, right, height, label, icon } = button;
	const whole = shown.folded ? height : (height - icon) / 2 + icon + 8 + label + 20;
	const width = whole * shown.scale;
	return {
		// In whole px, as browsers give them.
		offsetHeight: Math.round(height),
		offsetWidth: Math.round(whole),
		getBoundingClientRect: () =>
			rect(right - width, top + height * (1 - shown.scale), width, height * shown.scale),
		querySelector: (css: string) =>
			css === 'svg'
				? { getBoundingClientRect: () => rect(0, 0, icon * shown.scale, icon * shown.scale) }
				: {}
	} as unknown as HTMLElement;
}

beforeEach(() => {
	button = { top: 568, right: 377, height: 52, label: 128, icon: 20 };
	shown = { folded: false, scale: 1, position: 'fixed' };
	bar = { right: 331, height: 64 };
	unpinned = false;
	vi.stubGlobal('getComputedStyle', () => ({
		position: shown.position,
		getPropertyValue: (name: string) =>
			({ '--fab-gap': ' 8px', '--fab-end': '20px', '--gutter': '16px' })[name] ?? ''
	}));
	vi.stubGlobal('document', {
		documentElement: page,
		createRange: () => ({
			selectNodeContents: () => undefined,
			getBoundingClientRect: () => rect(0, 0, button.label * shown.scale, 20 * shown.scale)
		})
	});
});
afterEach(() => vi.unstubAllGlobals());

/* Unfolded it starts at 377 - (16 + 20 + 8 + 128 + 20) = 185. */
const heading = (end: number, top = 575, bottom = 635) => ({ end, top, bottom });

describe('the label of a floating button beside text', () => {
	it('has room until it comes within 8 px of the text', () => {
		expect(labelReaches(fab(), heading(177))).toBe(false);
		expect(labelReaches(fab(), heading(178))).toBe(true);
	});

	it.each([
		['folded', true, 1],
		['pressed', false, 0.96],
		['folded and pressed', true, 0.96]
	])('is judged the same while the button is %s', (_, folded, scale) => {
		shown = { ...shown, folded, scale };
		expect(labelReaches(fab(), heading(176))).toBe(false);
		expect(labelReaches(fab(), heading(179))).toBe(true);
	});

	it.each([
		[52, 20],
		[55.35, 26.3]
	])(
		'is judged the same folded and unfolded at every part of a pixel, %s px high',
		(height, icon) => {
			button = { ...button, height, icon, label: 127.7 };
			for (let end = 172; end < 182; end += 0.02) {
				shown.folded = false;
				const unfolded = labelReaches(fab(), heading(end));
				shown.folded = true;
				expect(labelReaches(fab(), heading(end)), `text ending at ${end}`).toBe(unfolded);
			}
		}
	);

	it('has room where the text stands above or below the button', () => {
		expect(labelReaches(fab(), heading(300, 480, 560))).toBe(false);
		expect(labelReaches(fab(), heading(300, 628, 690))).toBe(false);
		expect(labelReaches(fab(), heading(300, 480, 561))).toBe(true);
	});

	it('has room in the page’s flow, in a window too low for the bars', () => {
		shown.position = 'relative';
		expect(labelReaches(fab(), heading(300))).toBe(false);
	});

	it('grows with enlarged text', () => {
		button = { ...button, height: 56, label: 166, icon: 26 };
		// 377 - (15 + 26 + 8 + 166 + 20) = 142.
		expect(labelReaches(fab(), heading(134))).toBe(false);
		expect(labelReaches(fab(), heading(135))).toBe(true);
	});
});

/* With its label it is 192 px wide, and 16 px stay free on both sides. */
describe('the label of a floating button in the window', () => {
	it.each([
		['unfolded', false, 1, 'fixed'],
		['folded', true, 1, 'fixed'],
		['folded and pressed', true, 0.96, 'fixed'],
		['in the page', false, 1, 'relative']
	])('fits from 224 px on, %s', (_, folded, scale, position) => {
		shown = { folded, scale, position };
		page.clientWidth = 224;
		expect(labelFits(fab())).toBe(true);
		page.clientWidth = 223;
		expect(labelFits(fab())).toBe(false);
	});

	it('is judged the same folded and unfolded at every part of a pixel', () => {
		page.clientWidth = 224;
		for (button.label = 126; button.label < 130; button.label += 0.02) {
			shown.folded = false;
			const unfolded = labelFits(fab());
			shown.folded = true;
			expect(labelFits(fab()), `a label of ${button.label}`).toBe(unfolded);
		}
	});
});

describe('the place of its icon alone', () => {
	it('is the same folded, unfolded and drawn smaller', () => {
		const place = { start: 325, top: 568 };
		expect(iconPlace(fab())).toEqual(place);
		shown.folded = true;
		expect(iconPlace(fab())).toEqual(place);
		shown.scale = 0.8;
		expect(iconPlace(fab())?.start).toBeCloseTo(325);
		expect(iconPlace(fab())?.top).toBeCloseTo(568);
	});

	it('has not moved by a hair, and has once it is elsewhere', () => {
		const place = { start: 325, top: 568 };
		expect(moved(place, { start: 325.01, top: 567.99 })).toBe(false);
		expect(moved(place, { start: 325, top: 560 })).toBe(true);
		expect(moved(undefined, place)).toBe(true);
		expect(moved(place, undefined)).toBe(true);
		expect(moved(undefined, undefined)).toBe(false);
	});

	it('is none where the button stands in the page', () => {
		shown.position = 'static';
		expect(iconPlace(fab())).toBeUndefined();
	});
});

/* The small phone on its side is 536 px wide and 208 high: the tab bar ends at 403, the button at 520. */
describe('the place of a floating button by the tab bar', () => {
	beforeEach(() => {
		button.right = 520;
		bar = { right: 403, height: 64 };
		page.clientHeight = 208;
	});
	afterEach(() => (page.clientHeight = 700));

	it('is beside it in a low window, and above it from 270 px on', () => {
		expect(placeByBar(fab())).toBe('beside');
		page.clientHeight = 269;
		expect(placeByBar(fab())).toBe('beside');
		page.clientHeight = 270;
		expect(placeByBar(fab())).toBe('above');
	});

	it('is judged the same folded, pressed and unfolded', () => {
		for (const folded of [false, true])
			for (const scale of [1, 0.96]) {
				shown = { ...shown, folded, scale };
				expect(placeByBar(fab())).toBe('beside');
				expect(labelFitsBeside(fab())).toBe(false);
			}
	});

	it('needs 8 px free between them', () => {
		bar!.right = 460;
		expect(placeByBar(fab())).toBe('beside');
		bar!.right = 461;
		expect(placeByBar(fab())).toBe('crowded');
	});

	it('is where it was with the bars in the page', () => {
		unpinned = true;
		expect(placeByBar(fab())).toBe('above');
	});

	it('is where it was without a tab bar, its icon alone once a keyboard shrinks the window', () => {
		bar = undefined;
		expect(placeByBar(fab())).toBe('above');
		page.clientHeight = 100;
		expect(placeByBar(fab())).toBe('crowded');
	});

	it('leaves room for the label where the bar ends early enough', () => {
		bar!.right = 320;
		expect(labelFitsBeside(fab())).toBe(true);
		bar!.right = 321;
		expect(labelFitsBeside(fab())).toBe(false);
	});
});
