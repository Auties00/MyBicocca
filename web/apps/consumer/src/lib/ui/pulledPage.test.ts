import { describe, expect, it } from 'vitest';
import { roomOverKeyboard, tooLow } from './pulledPage.ts';

const upright = (top: number, height: number) => ({
	top,
	height,
	windowHeight: 540,
	windowWidth: 375
});

describe('roomOverKeyboard', () => {
	/* Read on an iPhone SE with iOS 15.5 and Safari's own keyboard. */
	it('keeps the room while a finger has pulled the page to its end', () => {
		const room = roomOverKeyboard();
		expect(room(upright(0, 540))).toBe(540);
		expect(room(upright(139, 350))).toBe(350);
		expect(room(upright(230, 310))).toBe(350);
		expect(room(upright(298, 242))).toBe(350);
		expect(room(upright(298, 242))).toBe(350);
		expect(room(upright(190, 350))).toBe(350);
	});

	it('takes the keyboard as it comes, with the page at its end too', () => {
		const room = roomOverKeyboard();
		room(upright(0, 540));
		expect(room(upright(190, 350))).toBe(350);
	});

	it('takes a keyboard that grows, and the end of it', () => {
		const room = roomOverKeyboard();
		room(upright(139, 350));
		expect(room(upright(139, 306))).toBe(306);
		expect(room(upright(0, 540))).toBe(540);
	});

	it('takes what a turned phone has', () => {
		const room = roomOverKeyboard();
		room(upright(139, 350));
		expect(room({ top: 209, height: 119, windowHeight: 328, windowWidth: 667 })).toBe(119);
	});
});

describe('tooLow', () => {
	const pulled = (pinned: number) => tooLow(350 - 8 - pinned, 242 - 8 - pinned, 96);

	it('leaves the head and the footer pinned under a pulled page while the body keeps a line', () => {
		expect(pulled(154)).toBe(false);
	});

	it('lets the whole sheet scroll where they would not fit any more', () => {
		expect(350 - 8 - 240).toBeGreaterThan(96);
		expect(pulled(240)).toBe(true);
		expect(pulled(200)).toBe(true);
	});

	it('takes a keyboard that grew for one only while everything fits', () => {
		const room = roomOverKeyboard();
		room(upright(190, 350));
		const kept = room(upright(250, 290));
		expect(kept).toBe(350);
		expect(tooLow(kept - 8 - 240, 290 - 8 - 240, 96)).toBe(true);
	});

	it('is as strict as ever where nothing is pulled', () => {
		expect(tooLow(95, 95, 96)).toBe(true);
		expect(tooLow(96, 96, 96)).toBe(false);
	});
});
