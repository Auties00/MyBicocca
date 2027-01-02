import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickOpened } from './opened.ts';

test('the tab a press opened: the only new page, or the one at the path the step expects when several are new', () => {
	const here = /^\/login\/moodle-remote$/;
	const sign = { id: 'WEBVIEW_1.3', url: 'http://127.0.0.1:4000/login/moodle-remote?state=x' };
	const other = { id: 'WEBVIEW_1.4', url: 'http://127.0.0.1:4000/help' };
	const blank = { id: 'WEBVIEW_1.5', url: 'about:blank' };
	assert.equal(pickOpened([], here), undefined);
	assert.equal(pickOpened([other], here), other);
	assert.equal(pickOpened([sign, other], here), sign);
	assert.throws(
		() => pickOpened([sign, other]),
		/2 new pages/,
		'with no path expected, two new pages are not told apart'
	);
	// New tabs that have no address yet are waited for.
	assert.equal(pickOpened([blank, { id: 'WEBVIEW_1.6' }], here), undefined);
	assert.throws(
		() => pickOpened([other, { id: 'WEBVIEW_1.7', url: 'http://127.0.0.1:4000/news' }], here),
		/2 new pages .* 0 of them at \^\\\/login/
	);
});
