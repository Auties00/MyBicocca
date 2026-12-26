import { describe, expect, it } from 'vitest';
import { barsAside, KeyboardReference, keyboardUp, type Typing } from './barsAside.ts';

/** A field of the page being filled in, at a height of page left. */
const typing = (fields: Partial<Typing>): Typing => ({
	editing: true,
	inBar: false,
	tabbing: false,
	height: 600,
	topbar: 56,
	...fields
});

describe('barsAside', () => {
	it('steps aside on a phone on its side at a large display size, the keyboard up', () => {
		// android-34-phone-firefox-2: 1080 px high at about 3.9 px a CSS pixel, Firefox shrinks the page.
		expect(barsAside(typing({ height: 62 }))).toBe(true);
		// Chrome 108 and later shrink only the view.
		expect(barsAside(typing({ height: 277, visualHeight: 70 }))).toBe(true);
	});

	it('stays on an ordinary phone with its keyboard up, and with no keyboard at all', () => {
		expect(barsAside(typing({ height: 380 }))).toBe(false);
		expect(barsAside(typing({ height: 740, visualHeight: 390 }))).toBe(false);
		expect(barsAside(typing({ editing: false, height: 62 }))).toBe(false);
	});

	it('stays for a field in the bar itself, and while Tab may be going to it', () => {
		expect(barsAside(typing({ height: 62, inBar: true }))).toBe(false);
		expect(barsAside(typing({ height: 62, tabbing: true }))).toBe(false);
	});
});

describe('keyboardUp', () => {
	it('stands the tab bar aside when the window or only its visible part shrinks for the keyboard', () => {
		// Chrome before 108 and Firefox: the window itself shrinks.
		expect(keyboardUp({ editing: true, height: 140, tallest: 286 })).toBe(true);
		// Chrome 159 on its side (android-29-phone-chrome-1): the window keeps 286, the visible part is 62.
		expect(keyboardUp({ editing: true, height: 286, visualHeight: 62, tallest: 286 })).toBe(true);
		// No field, or no keyboard: the bar stays.
		expect(keyboardUp({ editing: false, height: 286, visualHeight: 62, tallest: 286 })).toBe(false);
		expect(keyboardUp({ editing: true, height: 286, visualHeight: 286, tallest: 286 })).toBe(false);
		// A pinch zoom of 1.5 on a 740 px phone, a field focused, no keyboard: 493 shown is 740 unpinched.
		expect(
			keyboardUp({ editing: true, height: 740, visualHeight: 493, pinch: 1.5, tallest: 740 })
		).toBe(false);
		// The keyboard up in that pinched page: 200 shown is 300 unpinched.
		expect(
			keyboardUp({ editing: true, height: 740, visualHeight: 200, pinch: 1.5, tallest: 740 })
		).toBe(true);
		// A browser bar folding (a quarter or less of the height) is no keyboard.
		expect(keyboardUp({ editing: true, height: 286, visualHeight: 230, tallest: 286 })).toBe(false);
	});
});

describe('KeyboardReference', () => {
	// A phone 390x740; the keyboard leaves 420 in a browser that shrinks the window for it.
	const up = (reference: KeyboardReference, typed: boolean, height: number) =>
		keyboardUp({ editing: typed, height, tallest: reference.at(390, height) });

	it("keeps the keyboard's measure while a search field's clear button takes the focus a moment", () => {
		const reference = new KeyboardReference(390, 740);
		expect(up(reference, true, 740)).toBe(false);
		reference.resized(390, 420, true);
		expect(up(reference, true, 420)).toBe(true);
		// The clear button has the focus, then the field again: no resize, the keyboard stays up.
		up(reference, false, 420);
		expect(up(reference, true, 420)).toBe(true);
		// The field left, the keyboard gone: the bar is back and the measure the whole window.
		reference.resized(390, 740, false);
		expect(up(reference, false, 740)).toBe(false);
		expect(reference.at(390, 740)).toBe(740);
	});

	it('takes a window made lower for no keyboard, in either order with a checkbox', () => {
		// Split, then a checkbox pressed: it keeps the focus and brings up no keyboard.
		const split = new KeyboardReference(390, 740);
		split.resized(390, 370, false);
		expect(up(split, false, 370)).toBe(false);
		expect(split.at(390, 370)).toBe(370);
		// A checkbox pressed, then split: the window is followed all the same.
		const checkbox = new KeyboardReference(390, 740);
		expect(up(checkbox, false, 740)).toBe(false);
		checkbox.resized(390, 370, false);
		expect(checkbox.at(390, 370)).toBe(370);
		// Then a text field in the low window: its keyboard counts against the 370.
		checkbox.resized(390, 200, true);
		expect(up(checkbox, true, 200)).toBe(true);
	});

	it('takes the measure anew when the phone is turned', () => {
		const reference = new KeyboardReference(390, 740);
		reference.resized(390, 420, true);
		// Turned with the keyboard up: the new width's height is the measure.
		reference.resized(740, 150, true);
		expect(reference.at(740, 150)).toBe(150);
		expect(reference.at(390, 420)).toBe(420);
	});
});
