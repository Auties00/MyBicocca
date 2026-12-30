import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { describe, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { TimedOut } from './errors.ts';
import { poll, within } from './wait.ts';

const never = () => new Promise<never>(() => {});

describe('within', () => {
	test("gives the work's answer, or its own error, also one thrown at once", async () => {
		assert.equal(await within(1000, 'x', () => 'done'), 'done');
		await assert.rejects(within(1000, 'x', () => Promise.reject(RangeError('own'))), RangeError);
		await assert.rejects(within(1000, 'x', () => { throw RangeError('at once'); }), RangeError);
	});
	test('names what took too long, and stops the work', async () => {
		let stopped: unknown;
		const work = (signal: AbortSignal) => {
			signal.addEventListener('abort', () => (stopped = signal.reason));
			return never();
		};
		await assert.rejects(within(30, 'Reading the dialog', work), (error) => error instanceof TimedOut && /^Reading the dialog took longer than 0 s$/.test(error.message));
		assert.ok(stopped instanceof TimedOut);
	});
	test("says its own words and not the work's for being stopped", () =>
		assert.rejects(within(30, 'x', (signal) => delay(5000, undefined, { signal })), TimedOut));
	test('ends with the signal it is given, for its reason, before and during the work', async () => {
		const stop = new AbortController();
		const running = within(5000, 'x', (signal) => delay(5000, undefined, { signal }), stop.signal);
		stop.abort(RangeError('the job is stopped'));
		await assert.rejects(running, RangeError);
		let called = false;
		await assert.rejects(within(5000, 'x', () => (called = true), stop.signal), RangeError);
		assert.equal(called, false);
	});
	test('leaves nothing listening on a signal that lives on', async () => {
		const { signal } = new AbortController();
		await within(1000, 'x', () => 1, signal);
		assert.equal(getEventListeners(signal, 'abort').length, 0);
	});
	test('a late rejection of work given up is nobody’s', async () => {
		const unheard: unknown[] = [];
		const listener = (reason: unknown) => unheard.push(reason);
		process.on('unhandledRejection', listener);
		await assert.rejects(within(20, 'x', () => delay(60).then(() => Promise.reject(Error('late')))), TimedOut);
		await delay(120);
		process.off('unhandledRejection', listener);
		assert.deepEqual(unheard, []);
	});
});

describe('poll', () => {
	test('asks until there is an answer, false and 0 being answers', async () => {
		let asked = 0;
		assert.equal(await poll(() => (++asked < 3 ? undefined : false), { what: 'x', limit: 1000, every: 1 }), false);
		assert.equal(asked, 3);
	});
	test('asks one question at a time', async () => {
		let [open, most, asked] = [0, 0, 0];
		await poll(async () => {
			most = Math.max(most, ++open);
			await delay(10);
			open--;
			return ++asked === 4 ? true : undefined;
		}, { what: 'x', limit: 2000, every: 1 });
		assert.equal(most, 1);
	});
	test('gives up at its limit, also on a question that is never answered, and asks no more', async () => {
		let asked = 0;
		await assert.rejects(poll(() => void asked++, { what: 'The bar', limit: 60, every: 5 }), /^timed-out: The bar took longer than 0\.1 s$/);
		const then = asked;
		await delay(40);
		assert.equal(asked, then);
		await assert.rejects(poll(never, { what: 'x', limit: 20 }), TimedOut);
	});
	test('ends when an ask throws', () => assert.rejects(poll(() => { throw RangeError('no'); }, { what: 'x', limit: 1000 }), RangeError));
});
