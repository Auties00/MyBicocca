import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NotPressable } from '../device.ts';
import { backByFinger, barBetweenPages, barOverLayer, barOverPage, barOverStill, scrolledOff, withBarOver } from './barOverPage.ts';

// Device run 52489492203, Firefox 122 on Android 12L, 720x1280: the page says 320x418 CSS px.
const fresh = { left: 0, top: 244, right: 720, bottom: 1184 };
const stale = { left: 0, top: 132, right: 720, bottom: 1184 };
const visual = { width: 320, height: 418 };
const at = (more: Partial<Parameters<typeof barOverPage>[0]> = {}) =>
	barOverPage({ engine: 'gecko', version: '122.0.1', placed: 'top', view: stale, visual, ...more });

test('a folded bar is brought back by a finger only where the page has something to scroll', async () => {
	for (const [scrolled, moves] of [[62, ['up', 'down']], [0, ['up']]] as const) {
		const did: string[] = [];
		const back = await backByFinger({ up: async () => void did.push('up'), scrolled: async () => scrolled, down: async () => void did.push('down') });
		assert.deepEqual([did, back], [moves, scrolled > 0]);
	}
	await assert.rejects(backByFinger({ up: async () => {}, scrolled: () => Promise.reject(Error('no page')), down: async () => assert.fail('not asked') }));
});

test('the sign: Firefox up to 132, its bar at the top, the view a bar taller than the page says', () => {
	assert.equal(at(), 112);
	assert.equal(at({ view: fresh }), undefined, 'the page moved down with the bar');
	assert.equal(at({ version: '133.0' }), undefined, 'Firefox 133 moves the page');
	assert.equal(at({ version: '132.0.2' }), 112);
	assert.equal(at({ placed: 'bottom' }), undefined, 'with the bar at the bottom, the folded bar leaves this room');
	assert.equal(at({ engine: 'chromium' }), undefined);
	assert.equal(at({ version: 'unknown' }), undefined);
	// The page, too, holds the bar for folded: the bar in sight within the view says it. Beside the view, or half gone from the screen, it is no sign.
	const agreed = { view: stale, visual: { width: 320, height: 1052 / 2.25 } };
	assert.equal(at({ ...agreed, bar: { top: 132, bottom: 244 } }), 112);
	assert.equal(at({ ...agreed, bar: { top: 60, bottom: 172 } }), undefined);
	assert.equal(at({ ...agreed }), undefined, 'the bar folded away');
	assert.equal(at({ view: fresh, bar: { top: 132, bottom: 244 } }), undefined);
	// A few pixels of rounding are no bar.
	assert.equal(at({ view: { ...fresh, top: 230 } }), undefined);
});

test("a press's failure says the bar over the page with a layer open, once, and nothing without it", () => {
	const sign = barOverLayer(112, 'dialog');
	assert.equal(sign, "Firefox's address bar lay 112 px over the page, a dialog being open");
	const missed = () => Error('dialog[open] input[name=username]: its click reached div.top "Password", not the control');
	assert.equal((withBarOver(missed(), sign) as Error).message, `${missed().message}; ${sign}`);
	assert.equal((withBarOver(withBarOver(missed(), sign), sign) as Error).message, `${missed().message}; ${sign}`, 'once');
	assert.equal((withBarOver(missed(), undefined) as Error).message, missed().message, 'no bar over the page: as it was');
	assert.equal(withBarOver('gone', sign), 'gone');
	const busy = new NotPressable('main button: busy', 'busy');
	assert.equal(withBarOver(busy, sign), busy, 'the same error, by whose class the steps wait on');
	assert.equal(busy.message, `main button: busy; ${sign}`);
});

const ended0 = ['look', 'tall', 'scroll', 'look', 'blank', 'look'];

test('between two scenarios a bar over the page is ended on a tall page, the blank one opened again; one that lies right is left', async () => {
	const at = async (foot: boolean, ...over: (number | undefined)[]) => {
		const did: string[] = [];
		const said = await barBetweenPages({
			foot,
			over: async () => (did.push('look'), over.shift()),
			tall: async () => void did.push('tall'),
			scroll: async () => void did.push('scroll'),
			blank: async () => void did.push('blank')
		});
		return { said, did };
	};
	const between = (...over: (number | undefined)[]) => at(false, ...over);
	const foot = await at(true, 112, undefined, undefined);
	assert.deepEqual(foot.did, ended0);
	assert.match(foot.said!, /bar was left folded \(112 px\) at the foot between two scenarios \(Firefox up to 132, animations off\); on a tall page a finger's scroll ended it$/);
	assert.deepEqual(await between(undefined), { said: undefined, did: ['look'] });
	const ended = await between(112, undefined, undefined);
	assert.deepEqual(ended.did, ended0);
	assert.match(ended.said!, /lay 112 px over the page between two scenarios .*; on a tall page a finger's scroll ended it$/);
	assert.match((await between(112, 112, undefined, undefined)).said!, /; on a tall page 2 scrolls of a finger ended it$/);
	assert.match((await between(112, 112, 112, 112, 112)).said!, /4 scrolls of a finger left it so \(112 px\)$/);
	assert.match((await between(112, undefined, 112)).said!, /a finger's scroll left it so \(112 px\)$/, 'there again on the blank page');
});

test('scrolls again until the bar no longer lies over the page, four times at most', async () => {
	const off = async (...over: (number | undefined)[]) => {
		let made = 0;
		return { ...(await scrolledOff(async () => over.shift(), async () => void made++)), made };
	};
	assert.deepEqual(await scrolledOff(async () => 112, async () => {}, 2), { still: 112, scrolls: 2 }, 'before a press');
	assert.deepEqual(await off(undefined), { still: undefined, scrolls: 1, made: 1 });
	assert.deepEqual(await off(112, 112, undefined), { still: undefined, scrolls: 3, made: 3 });
	assert.deepEqual(await off(112, 112, 112, 97, undefined), { still: 97, scrolls: 4, made: 4 });
});

test('a miss on a page the scroll left under the bar says so, in other words than with a layer open', () => {
	assert.equal(barOverStill(154), "Firefox's address bar lay 154 px over the page, and a finger's scroll left it so");
});
