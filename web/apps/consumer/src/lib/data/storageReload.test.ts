import { describe, expect, it, vi } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import { errorMessage } from './errorMessage.ts';
import { toDataError } from './errors.ts';
import { StorageNotAnswering } from './idb.ts';
import { QueryCache, type QueryKey, type QuerySnapshot } from './queryCache.ts';
import { reloadOnceStorageAnswers } from './storageReload.ts';

const KEY = ['acct', 'a', 'moodle', 'posts', 75011];
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A cache as the app's is, whose storage answers when the test says so. */
function appCache() {
	let answer!: () => void;
	const answered = new Promise<void>((resolve) => (answer = resolve));
	const reload = reloadOnceStorageAnswers(
		(key: QueryKey) => cache.refresh(key),
		() => answered
	);
	const cache: QueryCache = new QueryCache({ toError: toDataError, onSettle: reload });
	return { cache, answer };
}

/** The same with a page that shows the query. */
function watching(load: () => Promise<string>) {
	const { cache, answer } = appCache();
	let last!: QuerySnapshot<string>;
	cache.observe(KEY, load, { staleMs: 0 }, (snapshot) => (last = snapshot));
	return { cache, answer, last: () => last };
}

describe('a query whose storage gives no answer', () => {
	it('says so, not that the app has an unexpected error', () => {
		expect(errorMessage(toDataError(new StorageNotAnswering()))).toBe(
			m.common_error_storage_not_answering()
		);
		expect(errorMessage(toDataError(new Error('a bug')))).toBe(m.common_error_unexpected());
	});

	it('keeps what is shown and loads again by itself once the storage answers', async () => {
		const load = vi
			.fn<() => Promise<string>>()
			.mockResolvedValueOnce('6 posts')
			.mockRejectedValueOnce(new StorageNotAnswering())
			.mockResolvedValue('7 posts');
		const { cache, answer, last } = watching(load);
		await settled();
		// A reply was sent.
		cache.invalidate(KEY);
		await settled();
		expect(last()).toMatchObject({ data: '6 posts', error: { storageNotAnswering: true } });
		expect(load).toHaveBeenCalledTimes(2);

		answer();
		await settled();
		expect(last()).toMatchObject({ data: '7 posts', error: undefined });
		expect(load).toHaveBeenCalledTimes(3);
	});

	it('does not ask over and over where the storage goes on failing', async () => {
		const load = vi.fn<() => Promise<string>>().mockRejectedValue(new StorageNotAnswering());
		const { answer } = watching(load);
		answer();
		for (let k = 0; k < 5; k++) await settled();
		expect(load).toHaveBeenCalledTimes(2);
	});

	it('is not loaded once more where Retry was faster', async () => {
		const load = vi
			.fn<() => Promise<string>>()
			.mockRejectedValueOnce(new StorageNotAnswering())
			.mockResolvedValue('7 posts');
		const { cache, answer, last } = watching(load);
		await settled();
		await cache.refresh(KEY);
		expect(last()).toMatchObject({ data: '7 posts', error: undefined });
		answer();
		await settled();
		expect(load).toHaveBeenCalledTimes(2);
	});

	it('is left alone for another failure', async () => {
		const load = vi.fn<() => Promise<string>>().mockRejectedValue(new Error('a bug'));
		const { answer } = watching(load);
		answer();
		for (let k = 0; k < 3; k++) await settled();
		expect(load).toHaveBeenCalledTimes(1);
	});

	it('is left alone where no page shows it, as after a prefetch', async () => {
		const load = vi.fn<() => Promise<string>>().mockRejectedValue(new StorageNotAnswering());
		const { cache, answer } = appCache();
		await cache.fetch(KEY, load, { staleMs: 0 }).catch(() => undefined);
		answer();
		for (let k = 0; k < 3; k++) await settled();
		expect(load).toHaveBeenCalledTimes(1);
	});
});
