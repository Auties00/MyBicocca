import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TabStrips } from './windows.ts';

const page = (id: string, url: string, type = 'page') => ({ id, type, url });

test('a page in no window’s tab strip is the browser’s own, whatever its address', async () => {
	const strips = new TabStrips();
	const inWindows = new Set(['app', 'newtab', 'dial']);
	const asked: string[] = [];
	const asking = async (_: string, work: (ask: (id: string) => Promise<unknown>) => Promise<void>) =>
		work(async (id) => {
			asked.push(id);
			if (id === 'gone') throw Error('No target with given id found');
			if (id === 'silent') throw Error('Browser.getWindowForTarget got no answer in 10 s');
			if (!inWindows.has(id)) throw Error('Browser window not found');
			return { windowId: 1 };
		});
	const targets = [
		page('app', 'https://ci.test/'),
		page('newtab', 'chrome://newtab/'),
		page('footer', 'chrome://newtab-footer/'),
		page('dropdown', 'chrome://address-bar-dropdown/', 'other'),
		// Opera tells a window for it, though its tab is closed.
		page('dial', 'chrome://startpage/'),
		page('gone', 'https://ci.test/closed'),
		page('silent', 'https://ci.test/busy')
	];
	assert.deepEqual([...(await strips.without(targets, 'app', asking))].sort(), ['dial', 'dropdown', 'footer']);
	assert.deepEqual(asked, ['app', 'newtab', 'footer', 'gone', 'silent']);
	// Those in a window are known; one that was in none is asked again, as it may have been opening.
	asked.length = 0;
	inWindows.add('footer');
	assert.deepEqual([...(await strips.without(targets.slice(0, 5), 'app', asking))], ['dropdown', 'dial']);
	assert.deepEqual(asked, ['footer']);
	asked.length = 0;
	await strips.without(targets.slice(0, 5), 'app', () => assert.fail('nothing left to ask'));
});

test('the questions go through the device’s own page, not a popup that may be closing', async () => {
	const through: string[] = [];
	const asking = async (id: string, work: (ask: (id: string) => Promise<unknown>) => Promise<void>) => {
		through.push(id);
		if (id === 'closing') throw Error('CDP connection closed');
		await work(async (target) => {
			if (target === 'closing') throw Error('No target with given id found');
		});
	};
	const targets = [page('closing', 'https://ci.test/popup'), page('app', 'https://ci.test/')];
	assert.deepEqual([...(await new TabStrips().without(targets, 'app', asking))], []);
	assert.deepEqual(through, ['app']);
});
