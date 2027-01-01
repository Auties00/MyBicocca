import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { DeviceDied } from '../device.ts';
import { filledOff, stopMarkers } from './markers.ts';
import { drawsOrStartsAgain, DRAWS_WITHIN_MS, FILL, windowDraws } from './windowDraws.ts';

/** A tablet's screen on its side, `share` of its width in `colour` and the rest white, under 250 rows of bars. */
function screen(colour: number[], share: number): Buffer {
	const png = new PNG({ width: 192, height: 120 });
	for (let i = 0; i < 192 * 120; i++) {
		const inPage = Math.floor(i / 192) >= 25 && i % 192 < 192 * share;
		png.data.set([...(inPage ? colour : [255, 255, 255]), 255], i * 4);
	}
	return PNG.sync.write(png);
}

test('the page filled with its colour is told from a window that kept an older picture', async () => {
	assert.equal(await filledOff(screen([0, 255, 0], 1), FILL), true);
	assert.equal(await filledOff(screen([0, 255, 0], 0), FILL), false);
	assert.equal(await filledOff(screen([186, 26, 26], 1), FILL), false);
	await stopMarkers();
});

/** A window that shows the page's colour from the look `from` on; what was asked of the page, in order. */
function look(from: number) {
	let clock = 0;
	let looks = 0;
	const asked: (string | null)[] = [];
	return {
		asked,
		looks: () => looks,
		run: () =>
			windowDraws({
				fill: async (colour) => void asked.push(colour),
				shot: async () => Buffer.alloc(0),
				filled: async () => ++looks >= from,
				pause: async () => void (clock += 500),
				now: () => clock
			})
	};
}

test('a slow screen is waited for, one that stands still is told, and the page gets its own colours back', async () => {
	const slow = look(6);
	assert.deepEqual([await slow.run(), slow.looks(), slow.asked], [true, 6, [FILL, null]]);
	const still = look(Infinity);
	assert.equal(await still.run(), false);
	assert.ok(still.looks() > DRAWS_WITHIN_MS / 500);
	assert.deepEqual(still.asked, [FILL, null]);
});

test('a browser whose window stands still is started anew, once, and said; still so after that, it is lost', async () => {
	let started = 0;
	let kept = 0;
	const keep = async () => `; the screen is in ${++kept}.png`;
	const again = async () => void started++;
	assert.equal(await drawsOrStartsAgain('after the turn', async () => true, again, keep), undefined);
	assert.deepEqual([started, kept], [0, 0]);
	assert.match((await drawsOrStartsAgain('after the turn', async () => started > 0, again, keep))!, /stood still after the turn: .*; the screen is in 1\.png; started anew, it draws$/);
	assert.equal(started, 1);
	await assert.rejects(drawsOrStartsAgain('after the turn', async () => false, again, keep), (error) => error instanceof DeviceDied && /in 2\.png, and again after the browser was started anew; the screen is in 3\.png$/.test(error.message));
	assert.equal(started, 2);
});
