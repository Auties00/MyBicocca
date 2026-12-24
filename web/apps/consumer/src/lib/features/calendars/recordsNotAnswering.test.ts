import { describe, expect, it, vi } from 'vitest';

let answer!: () => void;
vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	storageAnswered: () => new Promise<void>((done) => (answer = done))
}));

describe('external calendars whose storage gives no answer', () => {
	it('are read again once it answers, not left out for the visit', async () => {
		const error = new (await import('#lib/data/idb.ts')).StorageNotAnswering();
		const { ExternalCalendarRecords } = await import('./records.ts');
		let answering = false;
		let reads = 0;
		const views: unknown[] = [];
		class Records extends ExternalCalendarRecords {
			protected changed(view: unknown) {
				views.push(view);
			}
		}
		const records = new Records('a', {
			persistence: {
				read: async () => undefined,
				write: async () => undefined,
				remove: async () => undefined,
				entries: async () => {
					reads++;
					if (!answering) throw error;
					return [];
				}
			},
			lock: (_name, run) => run(),
			bus: { send: () => undefined, listen: () => () => undefined } as never,
			now: () => 0,
			volatile: async () => false,
			persistStorage: async () => undefined
		});
		await records.load();
		const before = reads;
		expect(before).toBeGreaterThan(0);
		answering = true;
		answer();
		await vi.waitFor(() => expect(reads).toBeGreaterThan(before));
	});
});
