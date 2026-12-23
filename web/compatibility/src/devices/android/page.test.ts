import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeviceDied } from '../device.ts';
import { classify, isDead, pageGone, WebDriverChannel } from './page.ts';

// The drivers' words in CI run 51154186076, after Chrome closed the device's tab and then stopped.
const noContext = () => Object.assign(Error('No such context found.'), { name: 'WebDriverError' });
const tabClosed = () =>
	Object.assign(Error('no such window: target window already closed\nfrom unknown error: web view not found\n  (Session info: chrome=138.0.7204.180)'), {
		name: 'WebDriverError'
	});

test('the web context gone is a dead browser, from any tab', () => {
	assert.equal(isDead(noContext()), true);
	assert.ok(classify(noContext(), 'Opening') instanceof DeviceDied);
	assert.match(pageGone(noContext(), false)!, /no web context for the browser/);
	assert.match(pageGone(noContext(), true)!, /no web context for the browser/);
});

test("the device's own tab gone is a dead browser; a tab the scenario opened is not", () => {
	assert.match(pageGone(tabClosed(), true)!, /own tab is gone \(no such window: target window already closed\)/);
	assert.equal(pageGone(tabClosed(), false), undefined);
	// Not dead by itself: whose tab it was decides (device.ts `#web`).
	assert.equal(isDead(tabClosed()), false);
	// A page that said no, or a document between navigations, is not a lost page.
	assert.equal(pageGone(Error('javascript error: __ci is not ready'), true), undefined);
	assert.equal(pageGone(Error('Execution context was destroyed'), true), undefined);
});

test('a device whose own tab or web context is gone is not alive, so the suite restarts it', async () => {
	const channel = (error: unknown) => new WebDriverChannel((async () => Promise.reject(error)) as never);
	assert.equal(await channel(tabClosed()).alive(), false);
	assert.equal(await channel(noContext()).alive(), false);
	// Between two documents the page is still alive.
	assert.equal(await channel(Error('Execution context was destroyed')).alive(), true);
	assert.equal(await new WebDriverChannel((async () => 1) as never).alive(), true);
});
