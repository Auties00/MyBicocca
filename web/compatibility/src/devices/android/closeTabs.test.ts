import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closeTabs, inNoTab, TabStuck, type TabDriver } from './closeTabs.ts';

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

test("a page Chrome keeps in no tab is not taken for a tab a scenario opened", () => {
	// As Chrome 159 listed them on the Android 14 foldable, 85 min after its start: its own tab, a tab a scenario
	// opened, the page in no tab, and the service worker, by its target's id as well.
	const [main, opened, kept, worker] = ['2D583416711892F07C0CFAF815B736BC', '6B0C6B5B1E0F4C0FA0F3C3B8E1E9A001', '1F454468E58F27428D08821CCFDDC66A', 'D50813369DFAF0D83067F5BFC94ACA65'];
	const page = (id: string, url: string) => ({ id, type: 'page', url });
	const list = [page('0', 'http://127.0.0.1/services'), page('3', 'about:blank'), page(kept, ''), { id: worker, type: 'service_worker', url: '' }];
	assert.deepEqual(inNoTab(list, main, [opened, kept]), [kept]);
	assert.deepEqual(inNoTab(list, main, [opened]), []);
	// Once it is a tab it has a number, and is closed like any other.
	assert.deepEqual(inNoTab([page('0', ''), page('4', '')], main, [kept]), []);
	// A browser that lists its tabs by their targets' ids, or by nothing known, tells nothing: all are tabs.
	assert.deepEqual(inNoTab([page(main, ''), page(kept, '')], main, [kept]), []);
	assert.deepEqual(inNoTab([page(kept, '')], main, [kept]), []);
	for (const unread of [undefined, null, {}, 'no answer', [null]]) assert.deepEqual(inNoTab(unread, main, [kept]), []);
});
