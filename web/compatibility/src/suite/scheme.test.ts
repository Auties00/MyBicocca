import assert from 'node:assert/strict';
import { test } from 'node:test';
import { imageChromeBelow } from '../config/android.ts';
import { targets } from '../config/matrix.ts';
import { schemeMismatch, schemeSkip } from './scheme.ts';

test("the page must see the screen's colour scheme: all four pairs", () => {
	assert.equal(schemeMismatch(true, true), undefined);
	assert.equal(schemeMismatch(false, false), undefined);
	assert.equal(schemeMismatch(true, false), 'The screen is set dark, the page sees prefers-color-scheme: light');
	assert.equal(schemeMismatch(false, true), 'The screen is set light, the page sees prefers-color-scheme: dark');
});

test("the check skips where no scheme is set and on the image's own Chrome, which no page call reaches", () => {
	const image = targets.find((t) => t.kind === 'android' && imageChromeBelow(t));
	const pinned = targets.find((t) => t.kind === 'android' && !imageChromeBelow(t));
	const desktop = targets.find((t) => t.kind === 'desktop');
	assert.ok(image && pinned && desktop);
	assert.match(schemeSkip(image, { dark: true })!, /The image's own Chrome has no page to ask/);
	assert.match(schemeSkip(desktop, undefined)!, /sets no colour scheme/);
	assert.equal(schemeSkip(pinned, { dark: true }), undefined);
	assert.equal(schemeSkip(pinned, { dark: false }), undefined);
});
