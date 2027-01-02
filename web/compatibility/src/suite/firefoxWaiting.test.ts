import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Target } from '../config/schema.ts';
import { firefoxKeptOld } from './firefoxWaiting.ts';

const firefox = { kind: 'android', browser: 'firefox', id: 'android-32-phone-firefox-1' } as unknown as Target;
// As run 51924981772 saw it on Firefox 122: the page new, the old worker in charge, the new one waiting.
const seen: Parameters<typeof firefoxKeptOld>[0] = {
	target: firefox,
	endedBrowser: true,
	version: '1798275977378-ci1',
	before: '1798275977378',
	page: '1798275977378-ci1',
	inCharge: '1798275977378',
	states: [{ installing: null, waiting: 'installed', active: 'activated' }],
	installedAgain: true
};

test("Firefox for Android's waiting worker forgotten at its end is the known limit, and only that", () => {
	assert.equal(firefoxKeptOld(seen), true);
	// An old PAGE is ours to fail: the student would run the old version.
	assert.equal(firefoxKeptOld({ ...seen, page: seen.before }), false);
	assert.equal(firefoxKeptOld({ ...seen, page: '' }), false);
	// Any other browser, or the app closed by its tab, the browser running on.
	assert.equal(firefoxKeptOld({ ...seen, target: { ...firefox, browser: 'chrome' } as Target }), false);
	assert.equal(firefoxKeptOld({ ...seen, target: { kind: 'desktop', browser: 'firefox' } as unknown as Target }), false);
	assert.equal(firefoxKeptOld({ ...seen, endedBrowser: false }), false);
	// A third version in charge, or none; nothing waiting, or not installed again since the start.
	assert.equal(firefoxKeptOld({ ...seen, inCharge: 'another' }), false);
	assert.equal(firefoxKeptOld({ ...seen, inCharge: '' }), false);
	assert.equal(firefoxKeptOld({ ...seen, states: [{ installing: null, waiting: null, active: 'activated' }] }), false);
	assert.equal(firefoxKeptOld({ ...seen, states: [{ installing: null, waiting: 'installed', active: 'activating' }] }), false);
	assert.equal(firefoxKeptOld({ ...seen, states: [{ installing: null, waiting: 'installing', active: 'activated' }] }), false);
	assert.equal(firefoxKeptOld({ ...seen, installedAgain: false }), false);
});
