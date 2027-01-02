import { describe, expect, it, vi } from 'vitest';

const disk = { answering: false, stored: undefined as unknown };
let answer!: () => void;

vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	storageAnswered: () => new Promise<void>((done) => (answer = done))
}));
vi.mock('#lib/data/queryStore.ts', async () => {
	const { StorageNotAnswering } =
		await vi.importActual<typeof import('#lib/data/idb.ts')>('#lib/data/idb.ts');
	return {
		idbPersistence: {
			read: async () => {
				if (!disk.answering) throw new StorageNotAnswering();
				return disk.stored === undefined ? undefined : { updatedAt: 0, data: disk.stored };
			},
			write: async (_key: string, entry: { data: unknown }) => {
				disk.stored = entry.data;
			},
			remove: async () => undefined,
			entries: async () => []
		}
	};
});

const entry = (id: string, at: number) => ({ query: id, id, title: id, at });

describe('search history while storage is silent', () => {
	it('a clear and its undo give back what was stored, and the old entries do not come back after a clear', async () => {
		const { SearchHistory } = await import('./history.svelte.ts');
		disk.stored = [entry('a', 1), entry('b', 2), entry('c', 3)];
		const history = new SearchHistory('acct');
		await history.load();
		await history.clear();
		expect(history.entries).toEqual([]);
		// Storage answers: the clear is written, the screen stays empty.
		disk.answering = true;
		answer();
		await vi.waitFor(() => expect(disk.stored).toEqual([]));
		expect(history.entries).toEqual([]);
		// Undo: what was stored comes back, on disk and on screen.
		history.restore();
		await vi.waitFor(() =>
			expect(disk.stored).toEqual([entry('a', 1), entry('b', 2), entry('c', 3)])
		);
	});
});
