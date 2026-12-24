import { describe, expect, it } from 'vitest';
import { barsAside, type Typing } from './barsAside.ts';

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
