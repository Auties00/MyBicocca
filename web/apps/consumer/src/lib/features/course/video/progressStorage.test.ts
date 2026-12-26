import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import type { ProgressUpdate } from './progress.ts';

/* How far each recording was watched lives only in this browser: here its storage is slow or silent. */
const disk = {
	stored: undefined as unknown,
	hold: undefined as Promise<void> | undefined,
	silent: false
};
let answer: (() => void) | undefined;
const told = vi.fn();

vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	storageAnswered: () => new Promise<void>((done) => (answer = done))
}));
vi.mock('#lib/data/unsaved.ts', () => ({ tellUnsaved: () => told() }));
vi.mock('#lib/data/queryStore.ts', async () => {
	const { StorageNotAnswering } =
		await vi.importActual<typeof import('#lib/data/idb.ts')>('#lib/data/idb.ts');
	return {
		idbPersistence: {
			read: async () => {
				if (disk.hold) await disk.hold;
				if (disk.silent) throw new StorageNotAnswering();
				return disk.stored === undefined
					? undefined
					: { updatedAt: 1, data: structuredClone(disk.stored) };
			},
			write: async (_key: string, entry: { data: unknown }) => {
				if (disk.silent) throw new StorageNotAnswering();
				disk.stored = structuredClone(entry.data);
			},
			remove: async () => undefined,
			entries: async () => []
		}
	};
});

const watched = (cmId: number, position: number): ProgressUpdate => ({
	cmId,
	courseId: 7,
	position,
	duration: 3600,
	title: `Lezione ${cmId}`,
	sectionTitle: null,
	courseTitle: 'Analisi I',
	entryId: null
});

let account = 0;
const kept = () => Object.keys((disk.stored as object | undefined) ?? {}).map(Number);

beforeEach(() => {
	vi.stubGlobal('indexedDB', {});
	disk.stored = { 1: { ...watched(1, 600), completed: false, updatedAt: 1 } };
	(disk.stored as Record<number, unknown>)[2] = {
		...watched(2, 900),
		completed: false,
		updatedAt: 2
	};
	disk.hold = undefined;
	disk.silent = false;
	told.mockReset();
	account++;
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const scope = () => ({ account: { id: `acct-${account}` } }) as unknown as SessionScope;

describe('video progress when the storage is slow or silent', () => {
	it('a recording saved while the storage takes over 2 s keeps the others', async () => {
		vi.useFakeTimers();
		let release!: () => void;
		disk.hold = new Promise<void>((done) => (release = done));
		const { saveProgress } = await import('./progress.ts');
		const saving = saveProgress(scope(), watched(3, 120));
		await vi.advanceTimersByTimeAsync(3_000);
		disk.hold = undefined;
		release();
		await vi.advanceTimersByTimeAsync(1_000);
		await saving;
		await vi.advanceTimersByTimeAsync(1_000);
		expect(kept()).toEqual([1, 2, 3]);
	});

	it('a recording starts while the storage gives no answer: from the start, not "loading" for good', async () => {
		disk.silent = true;
		const { progressSettled, videoProgressQuery } = await import('./progress.ts');
		const { cache } = await import('#lib/data/query.svelte.ts');
		const options = videoProgressQuery(scope());
		await cache
			.fetch(options.key, options.load, options.policy ?? { staleMs: 0 })
			.catch(() => undefined);
		const shown = cache.peek(options.key);
		expect(shown.data).toBeUndefined();
		expect(progressSettled(shown)).toBe(true);
	});

	it('one saved while the storage gives no answer joins the others once it answers', async () => {
		disk.silent = true;
		const { saveProgress } = await import('./progress.ts');
		const current = scope();
		await expect(saveProgress(current, watched(3, 120))).resolves.toMatchObject({
			saved: { cmId: 3, position: 120 }
		});
		await vi.waitFor(() => expect(told).toHaveBeenCalled());
		expect(kept()).toEqual([1, 2]);
		disk.silent = false;
		answer?.();
		await saveProgress(current, watched(4, 60));
		await vi.waitFor(() => expect(kept()).toEqual([1, 2, 3, 4]));
	});
});
