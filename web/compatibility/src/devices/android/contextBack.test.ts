import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTEXT_WAIT, contextBack } from './contextBack.ts';

/** A switch that fails with each of `errors` in turn, then succeeds, on a clock of its own. */
function browser(errors: string[], running = true) {
	let time = 0;
	const done = { changes: 0 };
	const run = contextBack(
		{
			change: async () => {
				const error = errors[done.changes++];
				if (error) throw Error(error);
			},
			gone: (error) => (error as Error).message === 'No such context found.',
			running: async () => running,
			sleep: async (ms) => void (time += ms)
		},
		() => time
	);
	return { run, done };
}
const GONE = 'No such context found.';

test('a page that is there is switched to once, and nothing is said', async () => {
	const { run, done } = browser([]);
	assert.equal(await run, undefined);
	assert.equal(done.changes, 1);
});

test('a page away for a moment, the browser running, is waited for, and the time is said', async () => {
	const { run, done } = browser([GONE, GONE]);
	assert.equal(await run, 1000);
	assert.equal(done.changes, 3);
});

test('a browser that has stopped is not waited for', async () => {
	const { run, done } = browser([GONE], false);
	await assert.rejects(run, /No such context/);
	assert.equal(done.changes, 1);
});

test('a page that stays away fails, after the whole wait', async () => {
	const { run, done } = browser(Array<string>(1000).fill(GONE));
	await assert.rejects(run, /No such context/);
	assert.equal(done.changes, CONTEXT_WAIT / 500 + 2);
});

test('any other error stands at once', async () => {
	const { run, done } = browser(['session deleted']);
	await assert.rejects(run, /session deleted/);
	assert.equal(done.changes, 1);
});
