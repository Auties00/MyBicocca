import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barBetweenPages, barOverLayer, barOverPage, barOverStill, withBarOver } from './barOverPage.ts';

// Device run 52489492203, Firefox 122 on Android 12L, 720x1280: the page says 320x418 CSS px.
const fresh = { left: 0, top: 244, right: 720, bottom: 1184 };
const stale = { left: 0, top: 132, right: 720, bottom: 1184 };
const visual = { width: 320, height: 418 };
const at = (more: Partial<Parameters<typeof barOverPage>[0]> = {}) =>
	barOverPage({ engine: 'gecko', version: '122.0.1', placed: 'top', view: stale, visual, ...more });

test('the sign: Firefox up to 132, its bar at the top, the view a bar taller than the page says', () => {
	assert.equal(at(), 112);
	assert.equal(at({ view: fresh }), undefined, 'the page moved down with the bar');
	assert.equal(at({ version: '133.0' }), undefined, 'Firefox 133 moves the page');
	assert.equal(at({ version: '132.0.2' }), 112);
	assert.equal(at({ placed: 'bottom' }), undefined, 'with the bar at the bottom, the folded bar leaves this room');
	assert.equal(at({ engine: 'chromium' }), undefined);
	assert.equal(at({ version: 'unknown' }), undefined);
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
});

test('between two scenarios a bar over the page is ended on a tall page, the blank one opened again; one that lies right is left', async () => {
	const between = async (...over: (number | undefined)[]) => {
		const did: string[] = [];
		const said = await barBetweenPages({
			over: async () => (did.push('look'), over.shift()),
			tall: async () => void did.push('tall'),
			scroll: async () => void did.push('scroll'),
			blank: async () => void did.push('blank')
		});
		return { said, did };
	};
	assert.deepEqual(await between(undefined), { said: undefined, did: ['look'] });
	const ended = await between(112, undefined);
	assert.deepEqual(ended.did, ['look', 'tall', 'scroll', 'blank', 'look']);
	assert.match(ended.said!, /lay 112 px over the page between two scenarios .* ended it$/);
	assert.match((await between(112, 112)).said!, /left it so \(112 px\)$/);
});

test('a miss on a page the scroll left under the bar says so, in other words than with a layer open', () => {
	assert.equal(barOverStill(154), "Firefox's address bar lay 154 px over the page, and a finger's scroll left it so");
});
