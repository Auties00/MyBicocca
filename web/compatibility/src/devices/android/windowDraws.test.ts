import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { cropOff, filledOff, stopMarkers } from './markers.ts';
import { drawsOrStartsAgain, DRAWS_WITHIN_MS, FILL, FILLS, losesFreeWindow, windowDraws } from './windowDraws.ts';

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
	// The page's own view, under the bars: an upright window's width of it (1200 px of 1920) is no filled page.
	const view = { left: 0, top: 25, right: 192, bottom: 120 };
	assert.equal(await filledOff(await cropOff(screen([0, 255, 0], 1), view), FILL, FILLS), true);
	assert.equal(await filledOff(screen([0, 255, 0], 1200 / 1920), FILL), true, 'the whole screen says too little');
	assert.equal(await filledOff(await cropOff(screen([0, 255, 0], 1200 / 1920), view), FILL, FILLS), false);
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

test('a look that takes all the time by itself is not the last: the page shown meanwhile is looked at again', async () => {
	let clock = 0;
	/** The colour is on the screen from the 2nd second on. */
	const run = (shows: number) =>
		windowDraws({
			fill: async () => {},
			shot: async () => Buffer.from(clock >= shows ? 'green' : 'white'),
			filled: async (png) => ((clock += DRAWS_WITHIN_MS + 1000), png.toString() === 'green'),
			pause: async () => void (clock += 500),
			now: () => clock
		});
	assert.equal(await run(2000), true);
	clock = 0;
	assert.equal(await run(Infinity), false);
	assert.ok(clock < 3 * DRAWS_WITHIN_MS, 'one that never shows is not looked at for ever');
});

/** A browser's window: what lies over it at each answer, and whether it draws with so many starts and answers behind it. */
function over(dialogs: string[][], draws: (started: number, answered: number) => boolean) {
	const done = { started: 0, answered: 0, kept: 0 };
	const window = {
		draws: async () => draws(done.started, done.answered),
		answer: async () => {
			const found = dialogs.shift() ?? [];
			done.answered += found.length;
			return found;
		},
		startAgain: async () => void done.started++,
		keep: async () => `; the screen is in ${++done.kept}.png`
	};
	return { done, run: () => drawsOrStartsAgain('after the turn', window) };
}

test('a browser whose window stands still is started anew, once, and said', async () => {
	const fine = over([], () => true);
	assert.equal(await fine.run(), undefined);
	assert.deepEqual(fine.done, { started: 0, answered: 0, kept: 0 });
	const still = over([], (started) => started > 0);
	const { said, draws } = (await still.run())!;
	assert.match(said, /stood still after the turn: .*; the screen is in 1\.png; started anew, it draws$/);
	assert.deepEqual([draws, still.done.started], [true, 1]);
});

test("a dialog of Android's over the page is put away, before anything is started and after", async () => {
	const launcher = `android: "Wait" to "Pixel Launcher isn't responding"`;
	const covered = over([[launcher]], (_, answered) => answered > 0);
	const { said, draws } = (await covered.run())!;
	assert.match(said, /^Something lay over the browser's page after the turn: .* in 1\.png; answered android: "Wait" to "Pixel Launcher isn't responding": it draws$/);
	assert.deepEqual([draws, covered.done.started], [true, 0]);
	const twice = over([[launcher], [launcher]], (_, answered) => answered > 1);
	assert.equal((await twice.run())!.draws, true);
	assert.deepEqual(twice.done, { started: 1, answered: 2, kept: 2 });
});

test('a window that stands still after that too is said, and costs no scenario', async () => {
	const stuck = over([], () => false);
	const { said, draws } = (await stuck.run())!;
	assert.match(said, /in 1\.png, and again after the browser was started anew; the screen is in 2\.png; the scenarios run all the same, and it is not looked at again until the screen shows a page's marks$/);
	assert.deepEqual([draws, stuck.done.started], [false, 1]);
});

test('only Firefox on Android 13 is known to lose its page in a free window it is moved to', () => {
	assert.ok(losesFreeWindow({ browser: 'firefox', api: '33' }));
	for (const target of [{ browser: 'firefox', api: '34' }, { browser: 'firefox', api: '32' }, { browser: 'chrome', api: '33' }]) assert.ok(!losesFreeWindow(target));
});
