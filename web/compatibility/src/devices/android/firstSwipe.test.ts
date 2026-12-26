import assert from 'node:assert/strict';
import test from 'node:test';
import { chromeLostFirstSwipe, swipeOnceMore, type Gesture } from './firstSwipe.ts';

const cancelled = (after: number, moves = 0, scrolled = false): Gesture => ({ down: 5000, moves, cancel: 5000 + after, scrolled });

test("Chrome's own cancel of the first swipe: within 10 ms, at most one move, nothing scrolled", () => {
	assert.equal(chromeLostFirstSwipe(cancelled(2), true, 'chrome'), true);
	assert.equal(chromeLostFirstSwipe(cancelled(5, 1), true, 'chrome'), true);
	assert.equal(chromeLostFirstSwipe(cancelled(10), true, 'chrome'), true);
});

test('any other lost swipe is not taken for it', () => {
	assert.equal(chromeLostFirstSwipe(cancelled(15), true, 'chrome'), false, 'cancelled late: the page or the app');
	assert.equal(chromeLostFirstSwipe(cancelled(3), false, 'chrome'), false, 'a later swipe the page cancels');
	assert.equal(chromeLostFirstSwipe(cancelled(3, 2), true, 'chrome'), false, 'moved before the cancel');
	assert.equal(chromeLostFirstSwipe(cancelled(3, 0, true), true, 'chrome'), false, 'the page scrolled');
	assert.equal(chromeLostFirstSwipe(cancelled(3), true, 'firefox'), false, 'Firefox');
	assert.equal(chromeLostFirstSwipe({ down: 5000, moves: 9, up: 5310, scrolled: false }, true, 'chrome'), false, 'arrived');
	assert.equal(chromeLostFirstSwipe({ ...cancelled(3), up: 5004 }, true, 'chrome'), false, 'lifted before the cancel');
	assert.equal(chromeLostFirstSwipe(null, true, 'chrome'), false, 'nothing seen');
});

/** The device's swipe with gestures as the page would tell them, one per swipe; what happened. */
async function made(gestures: (Gesture | null)[], first = true, browser = 'chrome') {
	let swipes = 0;
	const notes: string[] = [];
	let failed: string | undefined;
	await swipeOnceMore({
		first,
		browser,
		swipe: async () => void swipes++,
		gesture: async () => gestures[swipes - 1] ?? null,
		note: (line) => notes.push(line)
	}).catch((e: unknown) => (failed = String(e)));
	return { swipes, notes, failed };
}

const arrived: Gesture = { down: 5000, moves: 9, up: 5310, scrolled: false };

test('the device makes a lost first swipe once more, says so, and fails on a second cancel', async () => {
	assert.deepEqual(await made([arrived]), { swipes: 1, notes: [], failed: undefined }, 'arrived: once, no note');
	const retried = await made([cancelled(3), arrived]);
	assert.equal(retried.swipes, 2);
	assert.equal(retried.notes.length, 1);
	assert.equal(retried.failed, undefined);
	const twice = await made([cancelled(3), cancelled(4)]);
	assert.equal(twice.swipes, 2);
	assert.equal(twice.notes.length, 1, 'the note stays');
	assert.match(twice.failed ?? '', /cancelled the first swipe twice/);
	assert.deepEqual(await made([cancelled(3)], false), { swipes: 1, notes: [], failed: undefined }, 'not the first');
	assert.deepEqual(await made([null]), { swipes: 1, notes: [], failed: undefined }, 'gesture unreadable');
	assert.deepEqual(await made([cancelled(3)], true, 'firefox'), { swipes: 1, notes: [], failed: undefined }, 'Firefox');
});
