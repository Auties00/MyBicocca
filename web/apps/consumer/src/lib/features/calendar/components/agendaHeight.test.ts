import { describe, expect, it } from 'vitest';
import {
	agendaWindow,
	foldedHeight,
	LEAST_TRAVEL,
	openHeight,
	wholeLines
} from './agendaHeight.ts';

describe('the open agenda', () => {
	it('takes its share of an upright phone, with a notch or without', () => {
		expect(openHeight(568, 64, 0)).toBe(449);
		expect(openHeight(844, 123, 0)).toBe(667);
	});

	it('stops under the top bar in a low window', () => {
		expect(openHeight(276, 64, 0)).toBe(212);
		expect(openHeight(276, 100, 24)).toBe(152);
	});
});

/* The tab bar and its gap take 74 px; the date of a day ends 75 px down the sheet, the count 94. */
const date = { end: 186, bottom: 75 };

describe('the folded agenda', () => {
	it('takes the room under the month, and a least height where there is none', () => {
		expect(foldedHeight(300, 74, date)).toBe(300);
		expect(foldedHeight(-40, 74, date)).toBe(160);
		expect(foldedHeight(-40, 74)).toBe(160);
	});

	it('grows with the date, and with what covers its foot', () => {
		expect(foldedHeight(100, 74, { end: 238, bottom: 102.4 })).toBe(185);
		expect(foldedHeight(100, 120, date)).toBe(203);
	});

	it('lifts a date above the floating button only where they would touch', () => {
		const long = { end: 258, bottom: 102 };
		expect(foldedHeight(100, 74, long, { start: 244, up: 150 })).toBe(260);
		expect(foldedHeight(100, 74, long, { start: 259.9, up: 150 })).toBe(260);
		expect(foldedHeight(100, 74, long, { start: 260, up: 150 })).toBe(184);
		expect(foldedHeight(400, 74, long, { start: 244, up: 150 })).toBe(400);
	});

	it('asks for a window that shows the whole date and lets it open', () => {
		const long = { end: 258, bottom: 102 };
		for (const [line, button] of [
			[date, undefined],
			[long, { start: 244, up: 150 }]
		] as const) {
			const window = agendaWindow(72, 0, 74, line, button);
			const room = (of: number) => openHeight(of, 72, 0) - LEAST_TRAVEL;
			expect(room(window)).toBeGreaterThanOrEqual(line.bottom + (button?.up ?? 74));
			expect(room(window - 2)).toBeLessThan(foldedHeight(0, 74, line, button));
			expect(window).toBeLessThan(400);
		}
		expect(agendaWindow(72, 0, 74, date)).toBe(269);
	});

	it('shows the lines after the date whole or not at all', () => {
		const count = { end: 60, bottom: 94 };
		const none = { end: 130, bottom: 130 };
		expect(wholeLines(160, 74, [count, none])).toBe(0);
		expect(wholeLines(171, 74, [count, none])).toBe(0);
		expect(wholeLines(172, 74, [count, none])).toBe(1);
		expect(wholeLines(300, 74, [count, none])).toBe(2);
		expect(wholeLines(160, 74, [])).toBe(0);
	});

	it('hides a line that would run under the button', () => {
		const count = { end: 60, bottom: 94 };
		const none = { end: 330, bottom: 130 };
		expect(wholeLines(270, 74, [count, none], { start: 322, up: 138 })).toBe(2);
		expect(wholeLines(270, 74, [count, none], { start: 322, up: 150 })).toBe(1);
		expect(wholeLines(270, 74, [count, none], { start: 332, up: 150 })).toBe(2);
	});
});
