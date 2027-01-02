// An error Firefox makes itself as it leaves a page (errorLog.ts): not the page's, unless the page stays.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { reporting } from './errorLog.ts';

const FIREFOX = 'Mozilla/5.0 (Android 11; Mobile; rv:109.0) Gecko/115.0 Firefox/115.0';
const CHROME = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const CUT = 'Error: https://svelte.dev/e/state_unsafe_mutation';

/** A page of a browser: what it reports, how it throws and how it is left. */
function page(t: TestContext, userAgent: string) {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const view = new EventTarget();
	const reported: { kind: string; page: string; message: string; at: number }[] = [];
	const globals = {
		window: {},
		location: { pathname: '/elearning', search: '' },
		navigator: { userAgent, sendBeacon: (_path: string, text: string) => reported.push(JSON.parse(text) as (typeof reported)[number]) },
		addEventListener: view.addEventListener.bind(view),
		removeEventListener: view.removeEventListener.bind(view)
	};
	const before = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
	for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
	const log = console.error;
	t.after(() => {
		console.error = log;
		for (const [name, was] of before) {
			if (was) Object.defineProperty(globalThis, name, was);
			else Reflect.deleteProperty(globalThis, name);
		}
	});
	reporting();
	return {
		messages: () => reported.filter((r) => r.kind === 'exception').map((r) => r.message),
		reported,
		throws: (message: string) => view.dispatchEvent(Object.assign(new Event('error'), { message, error: new Error(message) })),
		leave: () => view.dispatchEvent(new Event('pagehide'))
	};
}

test("state Firefox's cut left behind is not the page's error once the page is left, and is told as such", (t) => {
	const { throws, leave, messages, reported } = page(t, FIREFOX);
	for (let i = 0; i < 3; i++) throws(CUT);
	t.mock.timers.tick(35);
	leave();
	t.mock.timers.tick(5000);
	assert.deepEqual(messages(), []);
	assert.deepEqual(reported.map((r) => [r.kind, r.page, r.message]), Array(3).fill(['left', '/elearning', CUT]));
});

test('on a page that stays it is reported, at the moment it was thrown', (t) => {
	const { throws, leave, messages, reported } = page(t, FIREFOX);
	const thrown = performance.now();
	throws(CUT);
	t.mock.timers.tick(1000);
	assert.deepEqual(messages(), [CUT]);
	assert.ok(reported[0]!.at - thrown < 500);
	leave();
	assert.equal(reported.length, 1, 'told once');
});

test('any other error of Firefox is reported at once', (t) => {
	const firefox = page(t, FIREFOX);
	firefox.throws('TypeError: x');
	assert.deepEqual(firefox.messages(), ['TypeError: x']);
});

test('in Chrome, which ends no script of a page it leaves, it is reported at once', (t) => {
	const chrome = page(t, CHROME);
	chrome.throws(CUT);
	assert.deepEqual(chrome.messages(), [CUT]);
});
