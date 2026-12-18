import { afterEach, describe, expect, it, vi } from 'vitest';

/** A fresh copy of the modules, each test with its own in-memory database. */
const load = async () => {
	vi.resetModules();
	vi.stubGlobal('indexedDB', undefined);
	const [{ idbPersistence }, idb] = await Promise.all([
		import('./queryStore.ts'),
		import('./idb.ts')
	]);
	return { persistence: idbPersistence, idb };
};

describe('idbPersistence', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('lists the records under a prefix, opened, leaving out those in the clear', async () => {
		const { persistence, idb } = await load();
		await persistence.write('acct/a/-/calendars/event/1', { data: { n: 1 }, updatedAt: 1 }, true);
		await persistence.write('acct/a/-/calendars/event/2', { data: { n: 2 }, updatedAt: 2 }, true);
		await persistence.write('acct/a/-/calendars/plain', { data: 3, updatedAt: 3 }, false);
		await persistence.write('acct/a/-/calendarsX/event/4', { data: 4, updatedAt: 4 }, true);
		expect(await persistence.entries('acct/a/-/calendars', true)).toEqual([
			['acct/a/-/calendars/event/1', { data: { n: 1 }, updatedAt: 1 }],
			['acct/a/-/calendars/event/2', { data: { n: 2 }, updatedAt: 2 }]
		]);
		expect(await persistence.entries('acct/a/-/calendars', false)).toHaveLength(3);
		expect(await idb.idbVolatile()).toBe(true);
	});

	it('removes a key and what lies under it, never a sibling that starts the same', async () => {
		const { persistence } = await load();
		for (const key of ['acct/a/-/x/1', 'acct/a/-/x/1/y', 'acct/a/-/x/10']) {
			await persistence.write(key, { data: key, updatedAt: 0 }, true);
		}
		await persistence.remove('acct/a/-/x/1');
		expect((await persistence.entries('acct/a', true)).map(([key]) => key)).toEqual([
			'acct/a/-/x/10'
		]);
	});
});
