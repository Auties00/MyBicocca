import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ownLines, saidAbout, takeOwn } from './ownScripts.ts';

/** A console entry as Appium gave it on iOS 17.5 and 26.5. */
const line = (text: string, url: string, at: number) => ({
	level: 'SEVERE',
	timestamp: at + 40,
	message: JSON.stringify({ source: 'javascript', level: 'error', text, type: 'log', line: 0, column: 0, url, repeatCount: 1, timestamp: at / 1000 })
});
const SCHEMA = "SyntaxError: Can't create duplicate variable: 'SchemaDataExtractorJS'";
const SHARING = "TypeError: null is not an object (evaluating 'this.viewportDominantIFrameElement().contentWindow')";
const SHARING_URL = 'safari://SharingLinkExtractor.js';
const T = 1_798_245_098_000;

test("Safari's two known lines each name the error of the same moment", () => {
	const lines = ownLines([line(SCHEMA, '', T), line(SHARING, SHARING_URL, T + 60_000)], 17);
	const [first, second] = takeOwn([{ at: T + 12 }, { at: T + 60_030 }], lines);
	assert.match(first!, /SchemaDataExtractorJS/);
	assert.match(second!, /SharingLinkExtractor\.js/);
});

const LATE = 'ResizeObserver loop completed with undelivered notifications.';

test('iOS 15: a ResizeObserver that answers late is named, one line for one error', () => {
	const late = line(LATE, '', T);
	assert.match(takeOwn([{ at: T + 20 }], ownLines([late], 15))[0]!, /ResizeObserver answered a frame late/);
	assert.equal(takeOwn([{ at: T + 20 }, { at: T + 36 }, { at: T + 52 }], ownLines([late], 15)).filter(Boolean).length, 1);
	assert.deepEqual(ownLines([line('ResizeObserver loop limit exceeded by the page', '', T)], 15), []);
});

test('iOS 15: the errors of a ResizeObserver that loops stay the page\'s, however many lines Safari writes', () => {
	const every = (n: number) => Array.from({ length: n }, (_, i) => ({ at: T + i * 16 }));
	const lines = (n: number) => ownLines(every(n).map(({ at }) => line(LATE, '', at)), 15);
	assert.deepEqual(takeOwn(every(120), lines(120)).filter(Boolean), []);
	assert.deepEqual(takeOwn(every(120), lines(1)).filter(Boolean), []);
	assert.deepEqual(takeOwn(every(20), lines(20)).filter(Boolean), []);
	assert.equal(takeOwn(every(19), lines(19)).filter(Boolean).length, 19);
	// Asked about again one by one, as the device does for those without a name.
	assert.deepEqual(takeOwn([every(120)[60]], lines(120), every(120)), [undefined]);
	// Another of Safari's scripts is named in a loop's midst all the same.
	assert.equal(takeOwn(every(120), ownLines([line(SCHEMA, '', T)], 15)).filter(Boolean).length, 1);
});

test('from iOS 17 the page is given the words: the line is left there to name nothing', () => {
	for (const major of [17, 18, 26]) assert.deepEqual(ownLines([line(LATE, '', T)], major), []);
});

test("Firefox's look at a field that gets the focus is named by its words, its place and its function", () => {
	const entry = (text: string, url: string, from: string) => {
		const { message, ...rest } = line(text, url, T);
		return { ...rest, message: JSON.stringify({ ...JSON.parse(message), stackTrace: { callFrames: [{ functionName: from, url }, { functionName: 'focus', url: '[native code]' }] } }) };
	};
	const words = "TypeError: undefined is not an object (evaluating 't.test')";
	assert.match(takeOwn([{ at: T + 8 }], ownLines([entry(words, 'user-script:5', 'elementAttrsMatchRegex')], 26))[0]!, /LoginsHelper\.js/);
	const others = [entry(words, 'http://127.0.0.1:4000/_app/app.js', 'elementAttrsMatchRegex'), entry(words, 'user-script:5', 'other'), entry('TypeError: t is null', 'user-script:5', 'elementAttrsMatchRegex'), line(words, 'user-script:5', T)];
	assert.deepEqual(ownLines(others, 26), []);
});

test('any other line names nothing: another script of Safari\'s, the same words from another place, a page\'s own', () => {
	const others = [
		line("SyntaxError: Can't create duplicate variable: 'OtherExtractorJS'", '', T),
		line(SCHEMA, 'http://127.0.0.1:4000/_app/app.js', T),
		line(SHARING, '', T),
		line(SHARING, 'safari://OtherExtractor.js', T),
		line('TypeError: null is not an object', SHARING_URL, T),
		{ message: 'not JSON', timestamp: T },
		{ message: 'null', timestamp: T }
	];
	assert.deepEqual(ownLines(others, 17), []);
});

test('what the console said about an error nobody knows is told, the nearest first, and that it said nothing', () => {
	const app = 'http://127.0.0.1:4000/_app/app.js';
	const entries = [line('TypeError: far', app, T + 9000), line('TypeError: second', '', T + 900), line('TypeError: first', app, T - 200), { message: 'not JSON', timestamp: T }];
	assert.equal(saidAbout({ at: T }, entries), `the browser's console about then: -200 ms: TypeError: first (${app}); 900 ms: TypeError: second (no address)`);
	assert.match(saidAbout({ at: T + 60_000 }, entries), /says no error within 5 s of it \(4 lines\)/);
});

test('two errors with one line leave one', () => {
	const own = takeOwn([{ at: T + 300 }, { at: T + 20 }], ownLines([line(SCHEMA, '', T)], 17));
	assert.equal(own.filter(Boolean).length, 1);
});

test('a line more than a second away names nothing, and a line is used once', () => {
	const lines = ownLines([line(SCHEMA, '', T)], 17);
	assert.deepEqual(takeOwn([{ at: T + 1001 }], lines), [undefined]);
	assert.deepEqual(takeOwn([{ at: T - 1001 }], lines), [undefined]);
	assert.ok(takeOwn([{ at: T + 1000 }], lines)[0]);
	assert.deepEqual(takeOwn([{ at: T + 1000 }], lines), [undefined]);
});
