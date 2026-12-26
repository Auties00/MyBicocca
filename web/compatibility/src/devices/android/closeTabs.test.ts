import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closeTabs, TabStuck, type TabDriver } from './closeTabs.ts';

const DIED = 'session deleted';
const dead = (error: unknown) => error instanceof Error && error.message === DIED;
const REMOVED = 'All window handles were removed, causing WebdriverIO to close the session.';

/** A driver with tabs `open`; `fails` decides each close (the tab stays when it fails). */
function driver(open: string[], fails: (handle: string, attempt: number) => Error | undefined) {
	const tabs = new Set(open);
	const attempts = new Map<string, number>();
	const slept: number[] = [];
	const fake: TabDriver = {
		handles: async () => [...tabs],
		close: async (handle) => {
			const attempt = (attempts.get(handle) ?? 0) + 1;
			attempts.set(handle, attempt);
			const error = fails(handle, attempt);
			if (error) throw error;
			tabs.delete(handle);
		},
		address: async (handle) => `http://127.0.0.1/${handle}`,
		sleep: async (ms) => void slept.push(ms)
	};
	return { fake, tabs, attempts, slept };
}

test('tabs that close are closed, with nothing to note', async () => {
	const { fake, tabs } = driver(['main', 'a', 'b'], () => undefined);
	assert.deepEqual(await closeTabs(fake, ['a', 'b'], dead), []);
	assert.deepEqual([...tabs], ['main']);
});

test('a tab still listed after the error is closed once more, and that is noted with what the driver said', async () => {
	// As on android-33-phone-chrome-1: the close answers an empty list and the tab stays.
	const { fake, tabs, attempts, slept } = driver(['main', 'a'], (_h, attempt) => (attempt === 1 ? Error(REMOVED) : undefined));
	const notes = await closeTabs(fake, ['a'], dead);
	assert.deepEqual([...tabs], ['main']);
	assert.equal(attempts.get('a'), 2);
	assert.deepEqual(slept, [1000]);
	assert.equal(notes.length, 1);
	assert.match(notes[0], /closed only when closed once more/);
	assert.match(notes[0], /closing a: All window handles were removed/);
	assert.match(notes[0], /answered \[main, a\] at once and \[main, a\] a second later \(main http:\/\/127\.0\.0\.1\/main, a http:\/\/127\.0\.0\.1\/a\)/);
});

test('a tab gone after the error is only noted', async () => {
	const { fake, tabs } = driver(['main', 'a'], () => undefined);
	const failing: TabDriver = { ...fake, close: async (h) => (await fake.close(h), Promise.reject(Error(REMOVED))) };
	const notes = await closeTabs(failing, ['a'], dead);
	assert.deepEqual([...tabs], ['main']);
	assert.match(notes[0], /closed with an error: closing a/);
});

test('a tab that stays after the second close is stuck, with both answers', async () => {
	const { fake } = driver(['main', 'a'], () => Error(REMOVED));
	await assert.rejects(closeTabs(fake, ['a'], dead), (error: unknown) => {
		assert.ok(error instanceof TabStuck);
		assert.match(error.message, /closing a: All window handles were removed.*; closed once more: All window handles were removed/);
		return true;
	});
});

test('a second close that answers but leaves the tab listed is stuck too', async () => {
	const { fake } = driver(['main', 'a'], (_h, attempt) => (attempt === 1 ? Error(REMOVED) : undefined));
	// The driver goes on listing the tab whatever closing did.
	const listing: TabDriver = { ...fake, handles: async () => ['main', 'a'] };
	await assert.rejects(
		closeTabs(listing, ['a'], dead),
		(error: unknown) => error instanceof TabStuck && /closed once more, then listed \[main, a\]/.test(error.message)
	);
});

test('a browser that died says so at once, and an unread list leaves the tab for stuck', async () => {
	const { fake } = driver(['main', 'a'], () => Error(DIED));
	await assert.rejects(closeTabs(fake, ['a'], dead), (error: unknown) => error instanceof Error && error.message === DIED);
	const { fake: other } = driver(['main', 'a'], () => Error(REMOVED));
	const unread: TabDriver = { ...other, handles: async () => Promise.reject(Error('no such window')) };
	await assert.rejects(closeTabs(unread, ['a'], dead), (error: unknown) => error instanceof TabStuck && /answered unread \(no such window\) at once/.test(error.message));
});
