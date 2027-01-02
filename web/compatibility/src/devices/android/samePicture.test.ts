import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Markers } from '../native.ts';
import { BEHIND_MS, marksOff, SAME_PICTURE_MS, SamePicture, seekMarkers, TRIES } from './samePicture.ts';

const missing: Markers = { kind: 'missing', screen: { width: 1080, height: 2340 } };
const covered: Markers = { kind: 'covered', seen: 2 };
const found: Markers = { kind: 'found', at: { x: 540, y: 2100 } };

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

/** A search over pictures given in turn (the last one repeated); `old`: of the page as it was. */
function search(pictures: { png: string; markers: Markers; old?: true }[]) {
	let clock = 0;
	let i = 0;
	let looked = 0;
	return {
		run: () =>
			seekMarkers({
				shot: async () => Buffer.from(pictures[Math.min(i, pictures.length - 1)].png),
				find: async () => {
					looked++;
					const { markers, old } = pictures[Math.min(i++, pictures.length - 1)];
					return { markers, current: !old };
				},
				pause: async (ms) => void (clock += ms),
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
	assert.deepEqual((await s.run()).markers, found);
	// Counted as tries, the four blank ones would have used up the six before the marks came.
	const counted = search([
		...Array.from({ length: 4 }, (_, n) => ({ png: `blank ${n}`, markers: missing })),
		...Array.from({ length: 4 }, (_, n) => ({ png: `drawn ${n}`, markers: missing })),
		{ png: 'marked', markers: found }
	]);
	assert.deepEqual((await counted.run()).markers, missing);
});

test('a screen that never changes ends the search, and leaves the second looks to the caller', async () => {
	// Missing and frozen: given back, not thrown, so the keyboard is still put away and the rest.
	const s = search([{ png: 'still', markers: missing }]);
	const result = await s.run();
	assert.deepEqual(result.markers, missing);
	assert.ok(result.frozen !== undefined && result.frozen >= SAME_PICTURE_MS);
	// A covered set counts its tries as before, the same picture or not: no 10 s for nothing.
	const c = search([{ png: 'still', markers: covered }]);
	assert.deepEqual((await c.run()).markers, covered);
	assert.equal(c.looked(), TRIES);
});

test('a picture of the page as it was is no try, though a spinner makes each a new one', async () => {
	// "Continua": the page marked, the screen going on with the spinner of the picture before, longer after each look.
	const turning = (n: number) => Array.from({ length: n }, (_, i) => ({ png: `spinner ${i}`, markers: missing, old: true as const }));
	const s = search([...turning(5), { png: 'marked', markers: found }]);
	assert.deepEqual(await s.run(), { markers: found, behind: 10_000 });
	const late = search([...turning(7), { png: 'marked', markers: found }]);
	assert.deepEqual(await late.run(), { markers: found, behind: 21_000 });
	// One that never comes ends after its time, and says how long; it is not taken for a hidden control sooner.
	const never = search(turning(200));
	assert.deepEqual(await never.run(), { markers: missing, behind: BEHIND_MS });
	assert.equal(never.looked(), 9, 'few looks: each keeps the screen from drawing');
	// The page as it is now, without the marks: hidden, after the usual looks, whatever turns on it.
	const hidden = search(Array.from({ length: 50 }, (_, i) => ({ png: `now ${i}`, markers: missing })));
	assert.deepEqual(await hidden.run(), { markers: missing, behind: undefined });
	assert.equal(hidden.looked(), TRIES);
});

test('erased marks are waited for, painted over once, and fail where they stay', async () => {
	const run = async (gone: (looks: number, over: number) => boolean) => {
		let clock = 0;
		let looks = 0;
		let over = 0;
		const ms = await marksOff({
			gone: async () => gone(++looks, over),
			over: async () => void over++,
			pause: async (ms) => void (clock += ms),
			now: () => clock
		});
		return { ms, looks, over };
	};
	assert.deepEqual(await run(() => true), { ms: 0, looks: 1, over: 0 });
	assert.deepEqual(await run((looks) => looks > 5), { ms: 6400, looks: 6, over: 1 }, 'the screen was behind');
	assert.deepEqual(await run((_, over) => over > 0), { ms: 3400, looks: 5, over: 1 }, 'left there until something else was drawn');
	assert.deepEqual(await run(() => false), { ms: null, looks: 11, over: 1 });
});
