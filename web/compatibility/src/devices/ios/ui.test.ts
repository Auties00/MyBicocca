// The iOS helpers that read the accessibility tree, against a stand-in session: an element found and
// gone before it is read is not shown (CI run 51478606835, iPadOS 15.5: the outside region of a menu
// that closed by itself, "PopoverDismissRegion", stale as Safari started, failed the whole target).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { displayed, gone, type Native } from './ui.ts';

function session(displayedOf: (id: string) => Promise<boolean>): Native {
	const browser = {
		findElements: async () => [{ 'element-6066-11e4-a52f-4d0cdf86b8b9': 'region' }, { 'element-6066-11e4-a52f-4d0cdf86b8b9': 'alert' }],
		isElementDisplayed: displayedOf
	} as unknown as WebdriverIO.Browser;
	return { browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 1024, height: 1366 }) };
}

test('an element gone between being found and being read is not shown', async () => {
	const stale = Object.assign(new Error('The previously found element ""PopoverDismissRegion" Other" is not present in the current view anymore'), { name: 'stale element reference' });
	const ui = session(async (id) => {
		if (id === 'region') throw stale;
		return true;
	});
	assert.deepEqual(await displayed(ui, 'name == "PopoverDismissRegion"'), ['alert']);
});

test('any other error of the session is not taken for an element gone', async () => {
	const ui = session(async () => {
		throw new Error('A session is either terminated or not started');
	});
	await assert.rejects(displayed(ui, 'type == "XCUIElementTypeAlert"'), /terminated or not started/);
	assert.equal(gone(new Error('stale element reference')), false);
	assert.throws(() => gone(new Error('invalid session id')), /invalid session id/);
});
