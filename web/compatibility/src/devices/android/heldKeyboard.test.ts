import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HELD_MS, holdsKeyboard, keyboardComes } from './heldKeyboard.ts';

/** A field whose keyboard comes `after` ms from the tap numbered `tap` (1 the first), on a clock of its own. */
function field(tap: number, after: number, held = true) {
	let time = 0;
	let tapped = 0;
	const done = { taps: 1, asked: 0 };
	const run = keyboardComes(
		{
			shown: async () => done.taps >= tap && time - tapped >= after,
			held: async () => (done.asked++, held),
			tapAgain: async () => {
				done.taps++;
				tapped = time;
			},
			sleep: async (ms) => void (time += ms),
			none: () => Error('no keyboard')
		},
		20_000,
		() => time
	);
	return { run, done, time: () => time };
}

test('a keyboard that comes in time is waited for, with no second tap', async () => {
	const { run, done } = field(1, HELD_MS - 500);
	assert.equal(await run, false);
	assert.deepEqual(done, { taps: 1, asked: 0 });
});

test('a keyboard the WebView held back comes with a second tap, and that is told', async () => {
	const { run, done } = field(2, 500);
	assert.equal(await run, true);
	assert.deepEqual(done, { taps: 2, asked: 1 });
});

test('a field of any other form, or in any other browser, is not tapped again', async () => {
	const { run, done } = field(2, 500, false);
	await assert.rejects(run, /no keyboard/);
	assert.deepEqual(done, { taps: 1, asked: 1 });
	const late = field(1, 15_000, false);
	assert.equal(await late.run, false);
});

test('a second tap that brings no keyboard either fails, and there is no third', async () => {
	const { run, done, time } = field(3, 0);
	await assert.rejects(run, /no keyboard/);
	assert.equal(done.taps, 2);
	assert.ok(time() <= HELD_MS + 20_500);
});

test('only the WebView of Android 14 and later holds it back', () => {
	assert.deepEqual([holdsKeyboard('webview', 37), holdsKeyboard('webview', 34), holdsKeyboard('webview', 32), holdsKeyboard('customtabs', 37), holdsKeyboard('chrome', 37)], [true, true, false, false, false]);
});

test('Firefox of Android 10 alone loses it from one field to the other, never at the first field', () => {
	assert.equal(holdsKeyboard('firefox', 29, true), true);
	assert.deepEqual([holdsKeyboard('firefox', 29), holdsKeyboard('firefox', 30, true), holdsKeyboard('firefox', 28, true), holdsKeyboard('chrome', 29, true), holdsKeyboard('webview', 32, true)], [false, false, false, false, false]);
});
