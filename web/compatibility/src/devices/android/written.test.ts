import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MOST, QUIET, valueWritten } from './written.ts';

/** A field that holds each value from so many ms on, and what `valueWritten` gives for it, after how long. */
async function reads(text: string, ...values: [from: number, value: string | null][]) {
	let time = 0;
	const value = await valueWritten(
		async () => values.findLast(([from]) => from <= time)![1],
		text,
		async (ms) => (time += ms),
		() => time
	);
	return { value, after: time };
}

test('a paste a busy page takes late is waited for, not made twice, and no longer than until it is there', async () => {
	assert.deepEqual(await reads('m.rossi99@campus.unimib.it', [0, ''], [3000, 'm.rossi99@campus.unimib.it']), { value: 'm.rossi99@campus.unimib.it', after: 3000 });
});

test('a value still growing is not judged before it stands', async () => {
	const growing = Array.from('prova', (_, at): [number, string] => [at * 3000, 'prova'.slice(0, at + 1)]);
	assert.deepEqual(await reads('prova', ...growing), { value: 'prova', after: 12_000 });
});

test('a letter lost is given as it stands, once nothing has changed for its time', async () => {
	assert.deepEqual(await reads('prova', [0, ''], [1000, 'prva']), { value: 'prva', after: 1000 + QUIET });
});

test('a field that went is not waited for', async () => {
	assert.deepEqual(await reads('prova', [0, ''], [250, null]), { value: null, after: 250 });
});

test('a value that never stands still is told after its longest time', async () => {
	const flickers = Array.from({ length: 100 }, (_, at): [number, string] => [at * 1000, at % 2 ? 'prva' : 'pova']);
	assert.equal((await reads('prova', ...flickers)).after, MOST);
});
