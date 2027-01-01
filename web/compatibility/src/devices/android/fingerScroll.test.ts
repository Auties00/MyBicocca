import assert from 'node:assert/strict';
import test from 'node:test';
import { NotPressable } from '../device.ts';
import { Covered, fingerScroll, Moved, provenAfterScroll } from './fingerScroll.ts';

/** A control proven as `tries` say, one after another: an error, or where to press. What happened. */
async function proven(tries: (Error | string)[], o: { engine?: string; keyboard?: boolean; layer?: string | Error; grew?: boolean } = {}) {
	const did: string[] = [];
	const said: string[] = [];
	let at = 0;
	const end = await provenAfterScroll({
		prove: async () => {
			did.push('prove');
			const answer = tries[at++];
			if (answer instanceof Error) throw answer;
			return answer;
		},
		engine: o.engine ?? 'gecko',
		keyboardShown: async () => o.keyboard ?? false,
		layer: async () => {
			if (o.layer instanceof Error) throw o.layer;
			return o.layer ?? '';
		},
		scroll: async () => {
			did.push('scroll');
			return { grew: o.grew ?? true, said: '1 swipe' };
		},
		warn: (line) => said.push(line),
		note: (line) => said.push(line)
	}).then(
		(point): { point?: string; failed?: string; waitedFor?: boolean } => ({ point, failed: undefined }),
		(e: Error) => ({ point: undefined, failed: e.message, waitedFor: e instanceof NotPressable })
	);
	return { ...end, did: did.join(' '), said };
}

test('a control that is there is proven once', async () => {
	assert.deepEqual(await proven(['here']), { point: 'here', failed: undefined, did: 'prove', said: [] });
});

test("after a finger's scroll only a control that went is still waited for: a busy, disabled or missing one fails its step", async () => {
	for (const [why, waitedFor] of [['busy', false], ['disabled', false], ['missing', false], ['gone', true]] as const)
		assert.deepEqual(await proven([new Moved('m'), new NotPressable(`x: ${why}`, why)]).then(({ failed, waitedFor }) => ({ failed, waitedFor })), {
			failed: `x: ${why}; after a finger's scroll (1 swipe), before it: m`,
			waitedFor
		});
	assert.equal((await proven([new NotPressable('x: busy', 'busy')])).waitedFor, true, 'before any finger');
});

test("in Firefox, a page that moved or a control half covered is proven again after a finger's scroll, and it is said", async () => {
	for (const error of [new Moved('m'), new Covered('c')]) {
		const { point, did, said } = await proven([error, 'here']);
		assert.equal(point, 'here');
		assert.equal(did, 'prove scroll prove');
		assert.deepEqual(said, [`${error.message}; scrolled with a finger, then looked for again`, "Finger's scroll: 1 swipe"]);
	}
});

test('no scroll for any other failure, in another browser or with the keyboard up', async () => {
	assert.equal((await proven([Error('not there'), 'here'])).did, 'prove');
	for (const error of [new Moved('m'), new Covered('c')]) {
		assert.equal((await proven([error, 'here'], { engine: 'chromium' })).did, 'prove');
		const typing = await proven([error, 'here'], { keyboard: true });
		assert.equal(typing.did, 'prove');
		assert.equal(typing.failed, error.message);
	}
});

test('a covered control is left as it is with a layer open, or one that cannot be read; a page that moved is not', async () => {
	assert.equal((await proven([new Covered('c'), 'here'], { layer: 'sheet' })).did, 'prove');
	assert.equal((await proven([new Covered('c'), 'here'], { layer: Error('no answer') })).failed, 'c');
	assert.equal((await proven([new Moved('m'), 'here'], { layer: 'sheet' })).point, 'here');
});

test("a control still covered fails: at once where the scroll gave the page no room, else at the second look", async () => {
	const none = await proven([new Covered('c'), 'here'], { grew: false });
	assert.equal(none.did, 'prove scroll');
	assert.equal(none.failed, "still covered, the page no higher; after a finger's scroll (1 swipe), before it: c");
	const still = await proven([new Covered('c'), new Covered('c again'), 'here']);
	assert.equal(still.did, 'prove scroll prove', 'one scroll, not one more each time');
	assert.equal(still.failed, "c again; after a finger's scroll (1 swipe), before it: c");
	assert.equal((await proven([new Moved('m'), 'here'], { grew: false })).point, 'here', 'a moved page is looked at again all the same');
});

test('a device that dies at the second look is told in its own words alone', async () => {
	const died = await proven([new Moved('m'), Error('chrome not reachable')]);
	assert.equal(died.failed, 'chrome not reachable');
});

test('a finger scrolls until the page has grown, three times at most', async () => {
	const scrolled = async (...heights: number[]) => {
		let swipes = 0;
		return fingerScroll({ height: async () => heights[Math.min(swipes, heights.length - 1)]!, swipe: async () => void swipes++, back: async () => {} });
	};
	assert.deepEqual(await scrolled(566, 634), { grew: true, said: '1 swipe, the page 566 px high, then 634' });
	assert.deepEqual(await scrolled(566, 568, 634), { grew: true, said: '2 swipes, the page 566 px high, then 634' });
	assert.deepEqual(await scrolled(566), { grew: false, said: '3 swipes, the page 566 px high, then 566' });
});

test("a page that got only a part of the toolbar's room is swiped again", async () => {
	const scrolled = async (room: () => Promise<number | undefined>, ...heights: number[]) => {
		let swipes = 0;
		return fingerScroll({ room, height: async () => heights[Math.min(swipes, heights.length - 1)]!, swipe: async () => void swipes++, back: async () => {} });
	};
	const bar = async () => 50;
	// Run 52935789431: 445 of 468 px, the blank strip over the page.
	assert.deepEqual(await scrolled(bar, 418, 445, 468), { grew: true, said: '2 swipes, the page 418 px high, then 468' });
	assert.deepEqual(await scrolled(bar, 418, 468), { grew: true, said: '1 swipe, the page 418 px high, then 468' });
	assert.deepEqual(await scrolled(bar, 418, 418, 445, 468), { grew: true, said: '3 swipes, the page 418 px high, then 468' });
	assert.deepEqual(await scrolled(bar, 445, 468), { grew: true, said: '2 swipes, the page 445 px high, then 468' }, 'half away before: no more to come');
	assert.deepEqual(await scrolled(bar, 418, 445, 418), { grew: false, said: '3 swipes, the page 418 px high, then 418' });
	for (const unknown of [async () => undefined, async () => Promise.reject(Error('no tree'))])
		assert.deepEqual(await scrolled(unknown, 418, 445, 468), { grew: true, said: '1 swipe, the page 418 px high, then 445' });
});

test("where a swipe at the page's end leaves the toolbar in, the page goes back a little before the next", async () => {
	const did: string[] = [];
	const scrolled = await fingerScroll({
		// At its end the page gives the toolbar no way; come from further up, it does.
		height: async () => (did.join(' ').endsWith('back on') ? 634 : 566),
		swipe: async () => did.push('on'),
		back: async () => did.push('back')
	});
	assert.deepEqual(did, ['on', 'back', 'on']);
	assert.deepEqual(scrolled, { grew: true, said: '2 swipes, the page 566 px high, then 634' });
});
