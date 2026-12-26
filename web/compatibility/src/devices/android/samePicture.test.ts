import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Markers } from '../native.ts';
import { SAME_PICTURE_MS, SamePicture, seekMarkers, TRIES } from './samePicture.ts';

const missing: Markers = { missing: true, screen: { width: 1080, height: 2340 } };
const covered: Markers = { covered: true, seen: 2 };
const found: Markers = { found: { x: 540, y: 2100 } };

test('a screenshot that is the last one again is told apart, with how long the screen showed it', () => {
	const watch = new SamePicture();
	const blank = Buffer.from('nearly blank');
	const drawn = Buffer.from('the page drawn');
	assert.deepEqual(watch.see(blank, 1000), { same: false, for: 0 });
	assert.deepEqual(watch.see(Buffer.from('nearly blank'), 1600), { same: true, for: 600 });
	assert.deepEqual(watch.see(blank, 4000), { same: true, for: 3000 });
	assert.deepEqual(watch.see(drawn, 4300), { same: false, for: 0 });
	assert.deepEqual(watch.see(drawn, 4800), { same: true, for: 500 });
});

/** A search over pictures given in turn (the last one repeated), the clock moving `step` ms a look. */
function search(pictures: { png: string; markers: Markers }[], step = 500) {
	let clock = 0;
	let i = 0;
	let looked = 0;
	return {
		run: () =>
			seekMarkers({
				shot: async () => Buffer.from(pictures[Math.min(i, pictures.length - 1)].png),
				find: async () => {
					looked++;
					return pictures[Math.min(i++, pictures.length - 1)].markers;
				},
				pause: async () => void (clock += step),
				now: () => clock
			}),
		looked: () => looked
	};
}

test('stale pictures are no try: the marks are found once the page is drawn', async () => {
	// The Inizia case: the same nearly blank picture four times, then the page with its marks.
	const s = search([
		...Array.from({ length: 4 }, () => ({ png: 'blank', markers: missing })),
		...Array.from({ length: 4 }, (_, n) => ({ png: `drawn ${n}`, markers: missing })),
		{ png: 'marked', markers: found }
	]);
	assert.deepEqual(await s.run(), { markers: found });
	// Counted as tries, the four blank ones would have used up the six before the marks came.
	const counted = search([
		...Array.from({ length: 4 }, (_, n) => ({ png: `blank ${n}`, markers: missing })),
		...Array.from({ length: 4 }, (_, n) => ({ png: `drawn ${n}`, markers: missing })),
		{ png: 'marked', markers: found }
	]);
	assert.deepEqual(await counted.run(), { markers: missing });
});

test('a screen that never changes ends the search, and leaves the second looks to the caller', async () => {
	// Missing and frozen: given back, not thrown, so the keyboard is still put away and the rest.
	const s = search([{ png: 'still', markers: missing }]);
	const result = await s.run();
	assert.deepEqual(result.markers, missing);
	assert.ok(result.frozen !== undefined && result.frozen >= SAME_PICTURE_MS);
	// A covered set counts its tries as before, the same picture or not: no 10 s for nothing.
	const c = search([{ png: 'still', markers: covered }]);
	assert.deepEqual(await c.run(), { markers: covered });
	assert.equal(c.looked(), TRIES);
});
