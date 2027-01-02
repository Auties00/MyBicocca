// A tab the page opened that the web inspector never lists (Safari on iOS 17): reached through the
// window the page got for it, its scripts run as in the tab itself, and where that window is not the
// one waited for the old failure stands.
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { inOpened, KEEP_OPENED, OPENED_URL, START, VIEWPORT } from './scripts.ts';
import { openedTab } from './windows.ts';

/** A page, and the tab its `window.open` gives, each a window of its own; scripts run as the driver runs them. */
function pages(address: string) {
	const tab = vm.createContext({ closed: false, innerWidth: 390, innerHeight: 700, devicePixelRatio: 3, scrollX: 0, scrollY: 5, location: { href: address }, close: () => (tab.closed = true) }) as Record<string, unknown>;
	tab.window = tab;
	// As an element with that id would be.
	tab.tab = {};
	tab.__ci = { add: (a: number, b: number) => a + b, where: () => (tab.location as { href: string }).href };
	const opened: unknown[][] = [];
	const page = vm.createContext({
		innerWidth: 1,
		Error,
		location: { href: 'http://127.0.0.1/login' },
		open: (...args: unknown[]) => {
			opened.push(args);
			return tab;
		}
	}) as Record<string, unknown>;
	page.window = page;
	const run = (source: string, ...args: unknown[]) => (vm.runInContext(`(function () {${source}\n})`, page) as (...a: unknown[]) => unknown).apply(page, args);
	return { tab, page, opened, run };
}

test('the window a page opens is kept, and the page gets it as before', () => {
	const { tab, page, opened, run } = pages('http://127.0.0.1/login/moodle-remote?state=1');
	run(KEEP_OPENED);
	run(KEEP_OPENED);
	assert.equal(run(OPENED_URL), null);
	assert.equal(vm.runInContext(`window.open('/login/moodle-remote', '_blank')`, page), tab);
	assert.deepEqual(opened, [['/login/moodle-remote', '_blank']]);
	assert.equal(run(OPENED_URL), 'http://127.0.0.1/login/moodle-remote?state=1');
	// Kept from the last press only.
	run(KEEP_OPENED);
	assert.equal(run(OPENED_URL), null);
});

test('a script run in the opened tab has its names and its arguments, and ends with the tab', () => {
	const { page, run } = pages('http://127.0.0.1/login/moodle-remote');
	run(KEEP_OPENED);
	vm.runInContext(`window.open('x')`, page);
	assert.equal((run(inOpened(VIEWPORT)) as { innerWidth: number }).innerWidth, 390);
	assert.equal((run(inOpened(START), 'c1', 'add', [2, 3]) as { value: unknown }).value, 5);
	assert.equal((run(inOpened(START), 'c2', 'where', []) as { value: unknown }).value, 'http://127.0.0.1/login/moodle-remote');
	assert.equal(run(inOpened('return this === window')), true);
	run(inOpened('window.close(); return true'));
	assert.equal(run(OPENED_URL), null);
	assert.throws(() => run(inOpened('return 1')), /The tab the page opened is closed/);
});

test("a press's count, armed and read through the opener, is the opened tab's own: its __ciPress and its marked control", () => {
	const { tab, page, run } = pages('http://127.0.0.1/login/moodle-remote');
	// Each window's bundle keeps its count on its own window and finds the control marked in its own document, as
	// page/press.ts does: the opener's must not answer for the tab.
	const bundle = (own: Record<string, unknown>, marked: string) => ({
		pressArm: () => ((own.__ciPress = { click: null, away: null }), 'armed in ' + marked),
		pressSeen: () => ({ ...(own.__ciPress as object), marked })
	});
	tab.__ci = bundle(tab, 'the tab\'s "Accedi"');
	page.__ci = bundle(page, 'the opener\'s "Accedi con UniMiB"');
	run(KEEP_OPENED);
	vm.runInContext(`window.open('x')`, page);
	assert.equal((run(inOpened(START), 'c1', 'pressArm', []) as { value: unknown }).value, 'armed in the tab\'s "Accedi"');
	assert.ok(tab.__ciPress, "the tab's own count");
	assert.equal(page.__ciPress, undefined, "the opener's untouched");
	assert.deepEqual((run(inOpened(START), 'c2', 'pressSeen', []) as { value: unknown }).value, { click: null, away: null, marked: 'the tab\'s "Accedi"' });
});

/** What `openedTab` needs of a device whose inspector lists its page only. */
function device(address: string, losesTabs: boolean) {
	const { page, run } = pages(address);
	run(KEEP_OPENED);
	vm.runInContext(`window.open('x')`, page);
	const core = { target: { browser: 'safari' }, before: new Set(['NATIVE_APP', 'WEBVIEW_1']), page: () => true, extra: new Set(), unseenTab: false };
	const tab = { script: async (source: string) => run(inOpened(source)), ready: async () => {} };
	return {
		core,
		tab,
		d: {
			core,
			losesTabs,
			contexts: async () => [{ id: 'NATIVE_APP' }, { id: 'WEBVIEW_1', url: 'http://127.0.0.1/login' }],
			script: async (source: string) => run(source),
			throughOpener: () => tab
		} as never
	};
}

test('a tab the inspector does not list in 10 s is worked through the page that opened it, and the next scenario starts Safari afresh', { timeout: 40_000 }, async (t) => {
	const log = t.mock.method(console, 'log', () => {});
	const { d, tab, core } = device('http://127.0.0.1/login/moodle-remote', true);
	const start = Date.now();
	assert.equal(await openedTab(d, /^\/login\/moodle-remote$/), tab);
	assert.ok(Date.now() - start >= 10_000);
	assert.equal(core.unseenTab, true);
	assert.match(String(log.mock.calls[0]?.arguments[0]), /does not list the tab the page opened \(http:\/\/127\.0\.0\.1\/login\/moodle-remote\)/);
});

test('elsewhere, or at another address, a tab that is not listed fails as before', { timeout: 80_000 }, async () => {
	await Promise.all(
		[device('http://127.0.0.1/login/moodle-remote', false), device('http://127.0.0.1/services', true), device('about:blank', true)].map(({ d }) =>
			assert.rejects(openedTab(d, /^\/login\/moodle-remote$/), /No new page in the web inspector 30 s after the last action/)
		)
	);
});
