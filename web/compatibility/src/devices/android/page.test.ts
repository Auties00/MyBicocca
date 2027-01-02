import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeviceDied } from '../device.ts';
import { afterRebuild, classify, isDead, pageGone, traversed, WebDriverChannel, type PageChannel } from './page.ts';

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

/**
 * A tab whose document and address follow a script of [after ms, document, address]: the latest step
 * reached is the tab's state. `next` resolves once the document differs, as the channels do.
 */
function tab(script: [number, string, string, { outside: number; own: number }?][]): PageChannel {
	const start = Date.now();
	const now = () => script.filter(([at]) => Date.now() - start >= at).at(-1)!;
	return {
		kind: 'probe',
		// The address, and the page's history moves as the latest step that names them says.
		call: async (name: string) =>
			name === 'historyMoves'
				? (script.filter(([at, , , moves]) => Date.now() - start >= at && moves).at(-1)?.[3] ?? { outside: 0, own: 0 })
				: now()[2],
		document: async () => now()[1],
		next: async (after, timeout = 1000) => {
			const end = Date.now() + timeout;
			while (now()[1] === after) {
				if (Date.now() > end) throw Error('No new document');
				await new Promise((resolve) => setTimeout(resolve, 20));
			}
		},
		alive: async () => true
	};
}

test('Back that brings a new document is done', async () => {
	await traversed(tab([[0, 'doc-1', '/elearning/5101'], [100, 'doc-2', '/calendar']]), 'doc-1', '/elearning/5101', 'Back', { timeout: 2000 });
});

test("Back within the app's own history (one document, another address) is done once the address holds", async () => {
	const page = tab([[0, 'doc-1', '/login?step=elearning'], [100, 'doc-1', '/login?step=courses']]);
	const start = Date.now();
	await traversed(page, 'doc-1', '/login?step=elearning', 'Back', { timeout: 3000, settle: 200 });
	assert.ok(Date.now() - start < 2500);
});

test('an address that changes and then becomes a new document is waited out, not taken at once', async () => {
	// The address changes just before the first second's wait ends, then a new document replaces it
	// (a route that redirects): taken as it stands, Back would end on the document about to go.
	const page = tab([[0, 'doc-1', '/a'], [950, 'doc-1', '/b'], [1150, 'doc-2', '/d']]);
	await traversed(page, 'doc-1', '/a', 'Back', { timeout: 3000, settle: 300 });
	assert.equal(await page.document(), 'doc-2');
});

test('Back that changes nothing fails, saying where the tab still is', async () => {
	await assert.rejects(
		traversed(tab([[0, 'doc-1', '/calendar?view=week']]), 'doc-1', '/calendar?view=week', 'Back', { timeout: 600 }),
		/Back: no new document and no new address in this tab within 600 ms \(still at \/calendar\?view=week\)/
	);
});

test('Back to another entry of the same address is done once the page holds still there, and said', async () => {
	// After a sign-out put the library's page in place of the account page: Back lands on the library again.
	const page = tab([
		[0, 'doc-1', '/services/library', { outside: 0, own: 0 }],
		[150, 'doc-1', '/services/library', { outside: 1, own: 0 }]
	]);
	assert.equal(await traversed(page, 'doc-1', '/services/library', 'Back', { timeout: 3000, settle: 200, movesBefore: 0 }), 'same-address');
	assert.equal(
		await traversed(tab([[0, 'doc-1', '/a'], [100, 'doc-1', '/b']]), 'doc-1', '/a', 'Back', { timeout: 3000, settle: 200, movesBefore: 0 }),
		'moved'
	);
});

test("the app's own history.back is not taken for Back, which then fails as one that did nothing", async () => {
	// A dialog closing by Back on its own: a popstate of the page's, at the same address.
	const page = tab([
		[0, 'doc-1', '/services', { outside: 0, own: 0 }],
		[100, 'doc-1', '/services', { outside: 0, own: 1 }]
	]);
	await assert.rejects(
		traversed(page, 'doc-1', '/services', 'Back', { timeout: 800, settle: 200, movesBefore: 0 }),
		/Back: no new document and no new address in this tab within 800 ms \(still at \/services\)/
	);
});

test('after the browser built its tab again: keep it, wait while none is listed, follow the one there, or give up', () => {
	assert.equal(afterRebuild('a', ['a', 'b']), 'keep');
	assert.equal(afterRebuild('a', []), 'wait');
	assert.deepEqual(afterRebuild('a', ['c']), { follow: 'c' });
	assert.deepEqual(afterRebuild('a', ['c', 'd']), { lost: 2 });
	// A view built again for certain: the old one, still listed for a moment, is waited out.
	assert.equal(afterRebuild('a', ['a'], true), 'wait');
	assert.equal(afterRebuild('a', ['a', 'b'], true), 'wait');
	assert.deepEqual(afterRebuild('a', ['b'], true), { follow: 'b' });
});
