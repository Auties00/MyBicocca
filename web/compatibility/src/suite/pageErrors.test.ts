import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pageErrors } from './pageErrors.ts';

const entry = (page: string) => `#2 exception: Script error. (${page}, 279 ms)\nno source given`;
const sourceless = [
	{ entry: entry('/services'), at: 1000 },
	{ entry: entry('/services'), at: 9000 }
];
const site = { errors: ['#2 console: Error: the app said so', ...sourceless.map((e) => e.entry)], sourceless, left: [] };

test("an error the browser's console names as its own is set aside, and noted", async () => {
	const notes: string[] = [];
	const left = await pageErrors(site, { ownErrors: async () => [{ own: "Safari's own" }, { own: "Safari's own" }] }, (line) => notes.push(line));
	assert.deepEqual(left, ['#2 console: Error: the app said so']);
	assert.deepEqual(notes, Array(2).fill("Not the page's: #2 exception: Script error. (/services, 279 ms) was thrown by Safari's own"));
	assert.equal(site.errors.length, 3, 'the evidence keeps them all');
});

test('two errors and one name leave one failure', async () => {
	const left = await pageErrors(site, { ownErrors: async () => [{ own: "Safari's own" }, {}] }, () => {});
	assert.equal(left.filter((e) => e.includes('Script error.')).length, 1);
});

test("an error nobody's known stays, with what the console said about then", async () => {
	const left = await pageErrors(site, { ownErrors: async () => [{ own: "Safari's own" }, { said: 'the console: TypeError: x (app.js)' }] }, () => {});
	assert.deepEqual(left, ['#2 console: Error: the app said so', entry('/services') + '\nthe console: TypeError: x (app.js)']);
});

test('no console, or one that cannot be read, leaves every error', async () => {
	assert.deepEqual(await pageErrors(site, {}, () => {}), site.errors);
	const notes: string[] = [];
	const unread = async () => {
		throw Error('no log of that type');
	};
	assert.deepEqual(await pageErrors(site, { ownErrors: unread }, (line) => notes.push(line)), site.errors);
	assert.match(notes.join(), /could not be read.*no log of that type/);
});

test('an error with a source is never asked about', async () => {
	const ownErrors = async () => assert.fail('asked');
	assert.deepEqual(await pageErrors({ errors: ['#2 exception: TypeError: x'], sourceless: [], left: [] }, { ownErrors }, () => {}), ['#2 exception: TypeError: x']);
});

test('what Firefox brought about as it left a page fails nothing, and is noted one by one', async () => {
	const notes: string[] = [];
	const left = ['#2 Error: a (/elearning, 772 ms)', '#2 Error: a (/elearning, 799 ms)'];
	assert.deepEqual(await pageErrors({ errors: [], sourceless: [], left }, {}, (line) => notes.push(line)), []);
	assert.deepEqual(notes, left.map((entry) => `Not the page's: Firefox ended its script as it left it: ${entry}`));
});
