import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ownLines, takeOwn } from './ownScripts.ts';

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
	const lines = ownLines([line(SCHEMA, '', T), line(SHARING, SHARING_URL, T + 60_000)]);
	const [first, second] = takeOwn([{ at: T + 12 }, { at: T + 60_030 }], lines);
	assert.match(first!, /SchemaDataExtractorJS/);
	assert.match(second!, /SharingLinkExtractor\.js/);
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
	assert.deepEqual(ownLines(others), []);
});

test('two errors with one line leave one', () => {
	const own = takeOwn([{ at: T + 300 }, { at: T + 20 }], ownLines([line(SCHEMA, '', T)]));
	assert.equal(own.filter(Boolean).length, 1);
});

test('a line more than a second away names nothing, and a line is used once', () => {
	const lines = ownLines([line(SCHEMA, '', T)]);
	assert.deepEqual(takeOwn([{ at: T + 1001 }], lines), [undefined]);
	assert.deepEqual(takeOwn([{ at: T - 1001 }], lines), [undefined]);
	assert.ok(takeOwn([{ at: T + 1000 }], lines)[0]);
	assert.deepEqual(takeOwn([{ at: T + 1000 }], lines), [undefined]);
});
