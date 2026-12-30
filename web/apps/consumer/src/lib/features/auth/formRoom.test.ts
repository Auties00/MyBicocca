import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { followFormKeyboard, holdsFocus } from './formRoom.ts';

const PHONE = { width: 390, height: 639 };
let view: EventTarget & { width: number; height: number; scale: number };
let page: EventTarget & { innerWidth: number; innerHeight: number };
let inForm: boolean;
let told: boolean[];
let stop: () => void;

/** The window's height, and the part of it on screen. */
function sized(innerHeight: number, visual = innerHeight) {
	page.innerHeight = innerHeight;
	view.height = visual;
	page.dispatchEvent(new Event('resize'));
	view.dispatchEvent(new Event('resize'));
}

beforeEach(() => {
	vi.useFakeTimers();
	view = Object.assign(new EventTarget(), { ...PHONE, scale: 1 });
	page = Object.assign(new EventTarget(), {
		innerWidth: PHONE.width,
		innerHeight: PHONE.height,
		scrollY: 0,
		visualViewport: view
	});
	vi.stubGlobal('window', page);
	vi.stubGlobal('HTMLElement', class {});
	vi.stubGlobal('document', { activeElement: null, documentElement: { clientWidth: 390 } });
	inForm = false;
	told = [];
	stop = followFormKeyboard(
		() => inForm,
		(up) => told.push(up)
	);
});

afterEach(() => {
	stop();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('gives the row’s room to the form once the keyboard is up, and back when it has gone', () => {
	inForm = true;
	// Safari 26 lowers the window with the visible part (iPhone 16e, iOS 26.0).
	sized(497, 407);
	expect(told).toEqual([true]);
	sized(639);
	expect(told).toEqual([true, false]);
});

it('keeps it while the form’s button is pressed with the keyboard still up', () => {
	inForm = true;
	sized(330);
	inForm = false;
	// The browser's bar moves a little; the keyboard is still there.
	sized(320);
	expect(told).toEqual([true]);
	sized(639);
	expect(told).toEqual([true, false]);
});

it('gives it back once the form is left, in a window made lower meanwhile', () => {
	inForm = true;
	sized(500);
	// Android's split screen, its divider drawn up: as the keyboard goes, the window stays as low.
	sized(400);
	vi.advanceTimersByTime(5000);
	expect(told).toEqual([true]);
	inForm = false;
	vi.advanceTimersByTime(900);
	// The next field, before it was a second.
	inForm = true;
	vi.advanceTimersByTime(5000);
	expect(told).toEqual([true]);
	inForm = false;
	// Counted anew: the 900 ms before were another leaving.
	vi.advanceTimersByTime(900);
	expect(told).toEqual([true]);
	vi.advanceTimersByTime(600);
	expect(told).toEqual([true, false]);
	// The 400 are the whole window now: a keyboard counts against them.
	inForm = true;
	sized(390);
	expect(told).toEqual([true, false]);
	sized(200);
	expect(told).toEqual([true, false, true]);
});

it('makes room for a keyboard that changes no size: the visible part was low before it', () => {
	// An iPhone 16e after Safari's "save your password?": 407 px of the window's 639, no keyboard.
	view.height = 407;
	vi.advanceTimersByTime(5000);
	expect(told).toEqual([]);
	inForm = true;
	vi.advanceTimersByTime(300);
	expect(told).toEqual([true]);
	// The page scrolled to the field; Safari says nothing of the lower window.
	page.innerHeight = 497;
	vi.advanceTimersByTime(5000);
	inForm = false;
	vi.advanceTimersByTime(1500);
	expect(told).toEqual([true, false]);
	inForm = true;
	vi.advanceTimersByTime(300);
	expect(told).toEqual([true, false, true]);
	sized(639);
	expect(told).toEqual([true, false, true, false]);
});

it('sees the focus inside the frame, and that a tap beside the fields took it', () => {
	const body = { localName: 'body' },
		field = { localName: 'input' };
	const page = { body, activeElement: field as { localName: string } | null };
	const frame = { localName: 'iframe', contentDocument: page as typeof page | null };
	const host = { contains: (at: unknown) => at === frame } as unknown as Element;
	const focus = (activeElement: unknown) => vi.stubGlobal('document', { activeElement });
	focus(frame);
	expect(holdsFocus(host)).toBe(true);
	page.activeElement = { localName: 'button' };
	expect(holdsFocus(host)).toBe(true);
	page.activeElement = body;
	expect(holdsFocus(host)).toBe(false);
	page.activeElement = null;
	expect(holdsFocus(host)).toBe(false);
	frame.contentDocument = null;
	expect(holdsFocus(host)).toBe(true);
	focus(field);
	expect(holdsFocus(host)).toBe(false);
	expect(holdsFocus(undefined)).toBe(false);
});

it('stays as it is with no keyboard: the browser’s bars, a window made lower, a field of the app', () => {
	inForm = true;
	sized(560);
	inForm = false;
	sized(300);
	inForm = true;
	sized(290);
	expect(told).toEqual([]);
});

it('listens no more once stopped', () => {
	inForm = true;
	sized(300);
	stop();
	inForm = false;
	vi.advanceTimersByTime(5000);
	sized(639);
	expect(told).toEqual([true]);
});
