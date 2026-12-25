import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// Compiled before the tests, which import it again for each page.
import './measure.ts';
import type { LessonEvent } from './model.ts';

const lesson: LessonEvent = {
	id: 'lesson',
	source: 'lesson',
	date: '2026-12-22',
	start: 10 * 60 + 30,
	end: 12 * 60 + 30,
	title: 'ALGORITMI E STRUTTURE DATI',
	shortLabel: 'ASD',
	location: null,
	cancelled: false,
	activityCode: null,
	subjectCode: null,
	partition: null,
	teachers: []
};

const SIGN = 0.55;
const DIGIT = 0.6;
const SEMI = 0.9;
const CONDENSED = 0.8;

/**
 * A page whose root computes to `root` px, with letters drawn `zoom` times larger than computed. A
 * zoom of the text alone (`text`, Firefox) enlarges the px of its styles too.
 */
function page(root: number, zoom: number, text = 1) {
	const scale = (root * zoom) / 16;
	const canvas = {
		font: '',
		// As in Safari 17, whose canvas has no narrower letters.
		measureText: (text: string) => ({
			width: text.length * SIGN * Number(/([\d.]+)px/.exec(canvas.font)![1])
		})
	};
	const documentElement = { hasAttribute: () => false };
	const least = Math.min(0.6875 * root, 11 * text);
	/** The size in px of a style as wide as `max(0.625rem, min(0.6875rem, 11px))`. */
	const computed = (font: string) =>
		Math.max(Number(/max\(([\d.]+)rem, min\(0\.6875rem, 11px\)\)/.exec(font)![1]) * root, least);
	vi.stubGlobal('document', {
		documentElement,
		fonts: { addEventListener: () => {}, removeEventListener: () => {} },
		body: { append: () => {} },
		createElement: (name: string) =>
			name === 'canvas'
				? { getContext: () => canvas }
				: {
						style: { cssText: '', fontSize: '' },
						textContent: '',
						getBoundingClientRect() {
							const letter = this.style.cssText.includes('tabular-nums') ? DIGIT : SIGN;
							return {
								width:
									this.textContent.length *
									letter *
									computed(this.style.cssText) *
									narrow(this.style.cssText) *
									zoom
							};
						},
						remove: () => {}
					}
	});
	vi.stubGlobal('addEventListener', () => {});
	vi.stubGlobal('removeEventListener', () => {});
	vi.stubGlobal('getComputedStyle', (element: { style?: { fontSize: string } }) => ({
		fontSize: `${element.style ? computed(element.style.fontSize) : root}px`,
		getPropertyValue: (name: string) =>
			name === '--text-scale' ? (scale === 1 ? '' : String(scale)) : 'sans-serif'
	}));
}

const narrow = (font: string) =>
	font.includes('semi-condensed') ? SEMI : font.includes('condensed') ? CONDENSED : 1;

beforeEach(() => void vi.resetModules());

afterEach(() => vi.unstubAllGlobals());

describe('cardLines', { timeout: 30_000 }, () => {
	it('draws no line the card would cut', async () => {
		page(16, 1);
		let { cardLines } = await import('./measure.ts');
		const title = 'Algoritmi e Strutture Dati';
		expect(cardLines(title, 148, 118, true)).toEqual({ oneLine: false, kind: true, place: true });
		// The place needs 93.3px, its last empty one aside.
		expect(cardLines(title, 148, 93, true)).toEqual({ oneLine: false, kind: true, place: true });
		expect(cardLines(title, 148, 92, true)).toEqual({ oneLine: false, kind: true, place: false });
		expect(cardLines('Reti', 148, 75, true)).toEqual({ oneLine: false, kind: true, place: true });
		expect(cardLines('Reti', 148, 74, true)).toEqual({ oneLine: false, kind: true, place: false });
		expect(cardLines('Reti', 148, 58, true)).toEqual({ oneLine: false, kind: true, place: false });
		expect(cardLines('Reti', 148, 57, true)).toEqual({ oneLine: true, kind: false, place: false });
		expect(cardLines(title, 148, 58, true)).toEqual({ oneLine: false, kind: false, place: false });
		expect(cardLines(title, 148, 55, true)).toEqual({ oneLine: true, kind: false, place: false });

		vi.resetModules();
		page(32, 1);
		({ cardLines } = await import('./measure.ts'));
		expect(cardLines(title, 148, 118, true)).toEqual({ oneLine: false, kind: false, place: false });
		expect(cardLines('Reti', 148, 118, true)).toEqual({ oneLine: false, kind: true, place: false });
		expect(cardLines(title, 148, 94, false).oneLine).toBe(false);
		expect(cardLines(title, 148, 178, true)).toEqual({ oneLine: false, kind: true, place: true });
	});
});

describe('cardText', { timeout: 30_000 }, () => {
	it.each([
		{ what: "at the design's size", root: 16, zoom: 1, drawn: 11 },
		{ what: 'at a root twice as large', root: 32, zoom: 1, drawn: 20 },
		{ what: 'where the browser draws text twice as large by itself', root: 16, zoom: 2, drawn: 22 },
		{ what: 'at a zoom of the text alone', root: 32, zoom: 1, text: 2, drawn: 22 }
	])('measures times as they are drawn $what', async ({ root, zoom, text, drawn }) => {
		page(root, zoom, text);
		const { cardText } = await import('./measure.ts');
		// "10:30–12:30", a step narrower: eight digits and three signs, each up to the next quarter px.
		const least = (8 * DIGIT + 3 * SIGN) * SEMI * drawn;
		expect(cardText(lesson).rangeSmall).toBeGreaterThanOrEqual(least);
		expect(cardText(lesson).rangeSmall).toBeLessThan(least + 0.75);
	});

	it('sets the short label narrower before it gives way to a dot', async () => {
		page(32, 1, 2);
		const { cardText } = await import('./measure.ts');
		const { cardDensity, ICON_PADDING } = await import('./layout.ts');
		const text = cardText(lesson);
		// "ASD" at 22px: 36.3px wide, 32.7 a step narrower.
		expect(text.label).toBe(32.75);
		expect(cardDensity(33 + ICON_PADDING, 120, text)).toBe('label');
		expect(cardDensity(32 + ICON_PADDING, 120, text)).toBe('dot');
	});
});

describe('stretchFor', { timeout: 30_000 }, () => {
	it('narrows a time only as far as its room asks', async () => {
		page(16, 1);
		const { cardFonts, stretchFor } = await import('./measure.ts');
		// "10:30" at 11px: 32.5px wide, 29.2 a step narrower, 24.9 at the narrowest.
		expect(stretchFor('10:30', cardFonts.small, 33)).toBe('normal');
		expect(stretchFor('10:30', cardFonts.small, 32)).toBe('semi-condensed');
		expect(stretchFor('10:30', cardFonts.small, 28)).toBe('condensed');
		expect(stretchFor('10:30', cardFonts.small, 24)).toBeUndefined();
	});
});

describe('lineStretch', { timeout: 30_000 }, () => {
	it('narrows a line that would lose letters, and to the narrowest one that loses some anyway', async () => {
		page(16, 1);
		const { lineStretch } = await import('./measure.ts');
		// At 11px 109px wide, 98 a step narrower, 83 at the narrowest; the card's padding is 12.
		const line = '14:00 · Segreteria';
		expect(lineStretch(line, 121, 14)).toBe('normal');
		expect(lineStretch(line, 120, 14)).toBe('semi-condensed');
		expect(lineStretch(line, 110, 14)).toBe('condensed');
		expect(lineStretch(line, 75, 14)).toBe('condensed');
	});

	it.each([
		{ by: 'a larger root', root: 32, zoom: 1, text: 1, drawn: 18 },
		{ by: 'the browser itself', root: 16, zoom: 2, text: 1, drawn: 22 },
		{ by: "Firefox's zoom of the text alone", root: 32, zoom: 1, text: 2, drawn: 22 }
	])('counts with the size a low card draws, enlarged by $by', async ({ drawn, ...sizes }) => {
		page(sizes.root, sizes.zoom, sizes.text);
		const { drawnRem, lineStretch } = await import('./measure.ts');
		// The style's rem come to the root's size, and the browser's own zoom on top of it.
		expect(drawnRem(14) * sizes.root * sizes.zoom).toBeCloseTo(14);
		const line = '14:00 · Segreteria';
		const width = line.length * SIGN * drawn;
		// The whole line's height, then one that leaves its letters four fifths of their size.
		expect(lineStretch(line, width + 13, drawn * 1.2)).toBe('normal');
		expect(lineStretch(line, width + 11, drawn * 1.2)).toBe('semi-condensed');
		expect(lineStretch(line, width * 0.8 + 13, drawn * 1.2 * 0.8)).toBe('normal');
		expect(lineStretch(line, width * 0.8 + 11, drawn * 1.2 * 0.8)).toBe('semi-condensed');
	});
});
