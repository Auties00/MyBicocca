// The page found on an iOS screen by its marks, and what is judged by it: the real pagePlace, its screen stood in for.
import '../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { device } from '../devices/ios/fixtures/laggingScreen.ts';
import { drawnPicture, viewportLook } from './drawn.ts';

test('a blank page stays red however far the screen lags: an earlier look\u2019s marks left on it are no letters', async () => {
	// One device for all the looks of a lag: the marks of one look are on the screen of the next.
	await Promise.all(
		[0, 1, 4, 5, 6, 7].map((lag) => {
			const d = device(lag);
			return assert.rejects(
				drawnPicture('p', () => viewportLook(d, false)),
				/the browser drew no text at all on the page|the page could not be found on the screen/,
				`the screen ${lag} pictures behind`
			);
		})
	);
});

test('a page that draws itself late is waited for before the marks, and passes with a note', async () => {
	const late = device(0, (pictures) => pictures > 3);
	const { note } = await drawnPicture('p', () => viewportLook(late, false));
	assert.match(String(note), /drawn late, by itself: the screen was all one colour in 3 pictures before/);
	const atOnce = device(0, () => true);
	assert.equal((await drawnPicture('p', () => viewportLook(atOnce, false))).note, undefined);
});

test('a page drawn only once the marks were drawn over it stays red, blank before or with its placeholders', async () => {
	for (const placeholders of [false, true]) {
		const d = device(0, (_, marked) => marked, [], true, placeholders);
		await assert.rejects(
			drawnPicture('p', () => viewportLook(d, false)),
			/none of the page's text until the placing marks were drawn over it/
		);
	}
});

test('placeholders whose text comes by itself before the marks are no fault: the last picture before the marks is judged', async () => {
	const d = device(0, (pictures) => pictures > 1, [], true, true);
	await drawnPicture('p', () => viewportLook(d, false));
});

test('a screen one colour through a whole wait is waited for once: its later looks go on at once, and stay red', async () => {
	// The pictures taken before each look's marks: the first look's screen and BLANK_LOOKS more, then one a look.
	const placed: number[] = [];
	const d = device(0, () => false, placed);
	await assert.rejects(drawnPicture('p', () => viewportLook(d, false)), /the browser drew no text at all on the page/);
	const before = placed.map((n, i) => n - (i ? placed[i - 1] : 0));
	assert.equal(before[0], 1 + 5 + 1 + 1, 'the first look: its picture, five more, the bars read again, and the last before the marks');
	assert.ok(before.slice(1).every((n) => n <= 7), `the later looks wait no more: ${before.join(', ')}`);
	assert.equal(before.length, 3);
});
