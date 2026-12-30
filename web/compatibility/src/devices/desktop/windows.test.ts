import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BrowserWindows, tabAtStart, TabStrips, untilOpened } from './windows.ts';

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

test('at start the page takes a tab in a tab strip, not the new tab page’s footer the driver gave first', async () => {
	const footer = { handle: 'footer', url: 'chrome://newtab-footer/', inStrip: false };
	const newtab = { handle: 'newtab', url: 'chrome://newtab/', inStrip: true };
	// Only the footer at first: the tab is waited for.
	let looks = 0;
	assert.equal(await tabAtStart('footer', async () => (++looks < 3 ? [footer] : [footer, newtab]), 1000, 1), 'newtab');
	assert.equal(looks, 3);
	// The driver's first one is kept where it is in a tab strip, whatever the order.
	const other = { handle: 'other', url: 'https://ci.test/', inStrip: true };
	assert.equal(await tabAtStart('newtab', async () => [footer, other, newtab], 1000, 1), 'newtab');
	// A look that fails is tried again in the time left; one that always fails says so at the end.
	let tries = 0;
	assert.equal(await tabAtStart('footer', async () => (++tries < 3 ? Promise.reject(Error('No target with given id found')) : [footer, newtab]), 1000, 1), 'newtab');
	await assert.rejects(tabAtStart('footer', () => Promise.reject(Error('fetch failed\nat …')), 20, 1), /no tab in a window's tab strip in 0\.02 s, only no window; the last look failed: fetch failed$/);
	await assert.rejects(
		tabAtStart('footer', async () => [footer, { handle: 'side', url: '', inStrip: false }], 20, 1),
		/no tab in a window's tab strip in 0.02 s, only chrome:\/\/newtab-footer\/, \(no address yet\)/
	);
});

test('only the question tells a tab at start: Opera’s Speed Dial counts while its tab is open, the footer not', async () => {
	const strips = new TabStrips();
	const asked: string[] = [];
	const asking = async (_: string, work: (ask: (id: string) => Promise<unknown>) => Promise<void>) =>
		work(async (id) => {
			asked.push(id);
			if (id === 'gone') throw Error('No target with given id found');
			if (id === 'silent') throw Error('Browser.getWindowForTarget got no answer in 10 s');
			if (id !== 'dial' && id !== 'newtab') throw Error('Browser window not found');
			return { windowId: 1 };
		});
	const targets = [
		page('footer', 'chrome://newtab-footer/'),
		page('dial', 'chrome://startpage/'),
		page('newtab', 'chrome://newtab/'),
		page('dropdown', 'chrome://address-bar-dropdown/', 'other'),
		// An unclear answer (gone meanwhile, or none) is no tab.
		page('gone', 'https://ci.test/closed'),
		page('silent', 'https://ci.test/busy')
	];
	assert.deepEqual([...(await strips.inOne(targets, asking))].sort(), ['dial', 'newtab']);
	assert.deepEqual(asked, ['footer', 'dial', 'newtab', 'gone', 'silent']);
});

/** A browser's windows as the driver lists them, those of the browser's own apart, and those closed. */
function browser(page: string, handles: string[], own: string[]) {
	const open = [...handles];
	const closed: string[] = [];
	let current = page;
	const session = {
		getWindowHandles: async () => [...open],
		getTitle: async () => current,
		getUrl: async () => `https://ci.test/${current}`,
		closeWindow: async () => {
			closed.push(current);
			open.splice(open.indexOf(current), 1);
		}
	};
	const windows = new BrowserWindows({
		handle: page,
		live: () => session as unknown as WebdriverIO.Browser,
		on: async () => session as unknown as WebdriverIO.Browser,
		select: async (handle: string) => {
			current = handle;
		},
		home: async () => {
			current = page;
		},
		dismissDialog: async () => undefined,
		surfaces: async (listed: string[]) => new Set(listed.filter((h) => own.includes(h)))
	});
	return { windows, closed };
}

test('the windows closed as others are never the browser’s last tab', async () => {
	// The page given the footer, a page of the browser's own: the only tab is no popup to close.
	const lost = browser('footer', ['footer', 'newtab'], ['footer']);
	await assert.rejects(lost.windows.closeOthers(true), /would close the browser's last tab and end it/);
	assert.deepEqual(lost.closed, []);
	// The page in its tab: a popup beside it is closed, the footer is left.
	const kept = browser('newtab', ['footer', 'newtab', 'popup'], ['footer']);
	await kept.windows.closeOthers(true);
	assert.deepEqual(kept.closed, ['popup']);
	assert.deepEqual(kept.windows.closedAtStart, ['window "popup" (https://ci.test/popup), open at start']);
});

/** A driver whose readings of the document are these, in turn; how many were taken. */
function reads(...answers: (string | Error)[]) {
	let taken = 0;
	const session = {
		executeScript: async () => {
			const answer = answers[Math.min(taken++, answers.length - 1)];
			if (answer instanceof Error) throw answer;
			return [answer, 'http://ci.test/'];
		}
	} as unknown as WebdriverIO.Browser;
	return { session, taken: () => taken };
}

test('a page is open once its document is interactive, whatever the driver said', async () => {
	const early = reads('loading', Error('execution contexts cleared'), 'loading', 'interactive');
	await untilOpened(early.session, 'http://ci.test/');
	assert.equal(early.taken(), 4);
});

test('a page with a dialog open is not waited for: the next call names the dialog', async () => {
	const dialog = reads(Error('unexpected alert open: {Alert text : Ciao}'));
	await untilOpened(dialog.session, 'http://ci.test/');
	assert.equal(dialog.taken(), 1);
});

test('a page that never becomes interactive is named, and a browser that is gone ends the wait', async () => {
	await assert.rejects(
		untilOpened(reads('loading').session, 'http://ci.test/x', 120),
		/ci\.test\/x did not become interactive in 120 ms$/
	);
	const refusing = reads(Error('javascript error: refused\nand its stack'));
	await assert.rejects(
		untilOpened(refusing.session, 'http://ci.test/', 120),
		/in 120 ms \(last error: .*javascript error: refused\)$/
	);
	const gone = reads(Error('invalid session id'), 'complete');
	await assert.rejects(untilOpened(gone.session, 'http://ci.test/'), /invalid session id/);
});
