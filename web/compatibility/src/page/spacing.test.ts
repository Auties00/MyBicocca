import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { offSpacing, SPACING_CSS, type Spaced } from './spacing.ts';

describe('text spacing (WCAG 1.4.12)', () => {
	// As a browser gives them for 16 px text under the style: 24, 1.92, 2.56 and, for a paragraph, 32.
	const spaced: Spaced = { tag: 'span', fontSize: '16px', lineHeight: '24px', letterSpacing: '1.92px', wordSpacing: '2.56px', marginBottom: '0px' };

	test('the style sets the four values on every element, over the page, and spaces paragraphs after', () => {
		assert.match(SPACING_CSS, /^\*, \*::before, \*::after \{ line-height: 1\.5 !important; letter-spacing: 0\.12em !important; word-spacing: 0\.16em !important; \}/);
		assert.match(SPACING_CSS, /p \{ margin-bottom: 2em !important; \}$/);
	});

	test('text with the four values passes, within rounding', () => {
		assert.equal(offSpacing(spaced), undefined);
		assert.equal(offSpacing({ ...spaced, letterSpacing: '1.9px', wordSpacing: '2.6px' }), undefined);
		assert.equal(offSpacing({ ...spaced, tag: 'p', marginBottom: '32px' }), undefined);
		// Nothing to measure in text with no size.
		assert.equal(offSpacing({ ...spaced, fontSize: '0px', lineHeight: 'normal' }), undefined);
	});

	test('a value the style did not reach is named, with what it should be', () => {
		// The page's own inline style, marked important, wins over the user's.
		assert.equal(offSpacing({ ...spaced, lineHeight: '20px' }), 'line height 20px, not 24px');
		assert.equal(offSpacing({ ...spaced, letterSpacing: 'normal', wordSpacing: '0px' }), 'letter spacing normal, not 1.92px, word spacing 0px, not 2.56px');
		assert.equal(offSpacing({ ...spaced, tag: 'p', marginBottom: '16px' }), 'space after the paragraph 16px, not 32px');
		// Only a paragraph is spaced after.
		assert.equal(offSpacing({ ...spaced, tag: 'li', marginBottom: '16px' }), undefined);
	});
});
