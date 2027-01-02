import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import type { Reservation } from './reservation.ts';

/*
 * The kept bookings live only in this browser's storage. Here that storage is made slow (it answers
 * after the query cache's 2 s), or silent (StorageNotAnswering) until the test lets it answer.
 */
const disk = {
	stored: undefined as unknown,
	updatedAt: 0,
	/** Reads wait for this to be called; undefined: they answer at once. */
	hold: undefined as Promise<void> | undefined,
	silent: false,
	reads: 0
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
				disk.reads++;
				if (disk.hold) await disk.hold;
				if (disk.silent) throw new StorageNotAnswering();
				return disk.stored === undefined
					? undefined
					: { updatedAt: disk.updatedAt, data: structuredClone(disk.stored) };
			},
			write: async (_key: string, entry: { data: unknown; updatedAt: number }) => {
				if (disk.silent) throw new StorageNotAnswering();
				disk.stored = structuredClone(entry.data);
				disk.updatedAt = entry.updatedAt;
			},
			remove: async () => undefined,
			entries: async () => []
		}
	};
});

const DAY = 24 * 60 * 60_000;
function booking(code: string, inDays: number): Reservation {
	const start = Date.now() + inDays * DAY;
	return {
		code,
		email: 'studente@campus.unimib.it',
		entryId: null,
		serviceId: 1,
		serviceName: 'Segreteria',
		serviceGroup: null,
		areaName: null,
		areaAddress: null,
		start,
		end: start + 15 * 60_000,
		qrCode: null,
		webConferenceUrl: null,
		createdAt: Date.now()
	};
}

let account = 0;
const codes = () => ((disk.stored as Reservation[] | undefined) ?? []).map((item) => item.code);

beforeEach(() => {
	// The app's cache keeps queries in IndexedDB where there is one: here the made-up storage above.
	vi.stubGlobal('indexedDB', {});
	disk.stored = [booking('A', 3), booking('B', 5)];
	disk.updatedAt = Date.now() - DAY;
	disk.hold = undefined;
	disk.silent = false;
	told.mockReset();
	account++;
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

/** A scope of an account of its own, so that no test sees another's list. */
const scope = () => ({ account: { id: `acct-${account}` } }) as unknown as SessionScope;

describe('kept bookings when the storage is slow or silent', () => {
	it('a booking saved while the storage takes over 2 s to answer is added to those kept', async () => {
		vi.useFakeTimers();
		let release!: () => void;
		disk.hold = new Promise<void>((done) => (release = done));
		const { saveReservation } = await import('./reservations.ts');
		const saving = saveReservation(scope(), booking('C', 7));
		await vi.advanceTimersByTimeAsync(3_000);
		disk.hold = undefined;
		release();
		await vi.advanceTimersByTimeAsync(1_000);
		await saving;
		await vi.advanceTimersByTimeAsync(1_000);
		expect(codes()).toEqual(['A', 'B', 'C']);
	});

	it('a list the storage gave no answer for is not taken for none: what is kept stays, the new one too', async () => {
		disk.silent = true;
		const { saveReservation } = await import('./reservations.ts');
		const current = scope();
		await saveReservation(current, booking('C', 7));
		// Not saved, and said so; nothing written over what is kept.
		await vi.waitFor(() => expect(told).toHaveBeenCalled());
		expect(codes()).toEqual(['A', 'B']);
		// The storage answers after all: the booking made meanwhile joins those kept, and so does the next.
		disk.silent = false;
		answer?.();
		await saveReservation(current, booking('D', 9));
		await vi.waitFor(() => expect(codes()).toEqual(['A', 'B', 'C', 'D']));
	});

	it('a page does not show "no bookings" while the list is not known', async () => {
		disk.silent = true;
		const { reservationsQuery } = await import('./reservations.ts');
		const { cache } = await import('#lib/data/query.svelte.ts');
		const options = reservationsQuery(scope());
		await cache
			.fetch(options.key, options.load, options.policy ?? { staleMs: 0 })
			.catch(() => undefined);
		const shown = cache.peek(options.key);
		expect(shown.data).toBeUndefined();
		expect(shown.error).toMatchObject({ kind: 'unknown', storageNotAnswering: true });
		expect(codes()).toEqual(['A', 'B']);
		// Once the storage answers, the list kept shows.
		disk.silent = false;
		answer?.();
		await cache.refresh(options.key);
		await vi.waitFor(() =>
			expect(cache.peek<Reservation[]>(options.key).data?.map((item) => item.code)).toEqual([
				'A',
				'B'
			])
		);
	});

	it('"Riprova" reads again where the storage answers a new read, though not the one it left waiting', async () => {
		disk.silent = true;
		const { reservationsQuery } = await import('./reservations.ts');
		const { cache } = await import('#lib/data/query.svelte.ts');
		const options = reservationsQuery(scope());
		await cache
			.fetch(options.key, options.load, options.policy ?? { staleMs: 0 })
			.catch(() => undefined);
		expect(cache.peek(options.key).error).toMatchObject({ storageNotAnswering: true });
		// New reads answer; the one left waiting never does (no late answer).
		disk.silent = false;
		await cache.refresh(options.key);
		expect(cache.peek<Reservation[]>(options.key).data?.map((item) => item.code)).toEqual([
			'A',
			'B'
		]);
	});

	it('two reads asked at once read once, and a late answer of the one before changes nothing', async () => {
		disk.silent = true;
		const { reservationsQuery, saveReservation } = await import('./reservations.ts');
		const { cache } = await import('#lib/data/query.svelte.ts');
		const current = scope();
		const options = reservationsQuery(current);
		await cache
			.fetch(options.key, options.load, options.policy ?? { staleMs: 0 })
			.catch(() => undefined);
		// A booking made while nothing could be read: kept to be merged.
		await saveReservation(current, booking('C', 7));
		await vi.waitFor(() => expect(told).toHaveBeenCalled());
		disk.silent = false;
		const before = disk.reads;
		const [one, two] = await Promise.all([options.load(), options.load()]);
		expect(disk.reads - before).toBe(1);
		expect(one.map((item) => item.code)).toEqual(['A', 'B', 'C']);
		expect(two.map((item) => item.code)).toEqual(['A', 'B', 'C']);
		await vi.waitFor(() => expect(codes()).toEqual(['A', 'B', 'C']));
		// The read left waiting answers after all: nothing lost, nothing twice.
		answer?.();
		await new Promise((done) => setTimeout(done, 50));
		expect(codes()).toEqual(['A', 'B', 'C']);
		expect((await options.load()).map((item) => item.code)).toEqual(['A', 'B', 'C']);
	});

	it('a save the storage never answers ends, says the booking is not kept here, and fails nothing', async () => {
		disk.silent = true;
		const { saveReservation, forgetReservation } = await import('./reservations.ts');
		const current = scope();
		await expect(saveReservation(current, booking('C', 7))).resolves.toBeUndefined();
		await expect(forgetReservation(current, 'A')).resolves.toBeUndefined();
		await vi.waitFor(() => expect(told).toHaveBeenCalled());
		expect(codes()).toEqual(['A', 'B']);
	});

	it('two tabs each saving one keep both', async () => {
		// Web Locks, one holder at a time per name, as the browser gives them across tabs.
		const queues = new Map<string, Promise<unknown>>();
		const locks = {
			request: (name: string, _options: unknown, run: () => Promise<unknown>) => {
				const turn = (queues.get(name) ?? Promise.resolve()).then(run);
				queues.set(
					name,
					turn.catch(() => undefined)
				);
				return turn;
			}
		};
		vi.stubGlobal(
			'navigator',
			Object.defineProperty(Object.create(globalThis.navigator ?? {}), 'locks', { value: locks })
		);
		const { saveReservation } = await import('./reservations.ts');
		vi.resetModules();
		const other = await import('./reservations.ts');
		const current = scope();
		await Promise.all([
			saveReservation(current, booking('C', 7)),
			other.saveReservation(current, booking('D', 9))
		]);
		await vi.waitFor(() => expect(codes()).toEqual(['A', 'B', 'C', 'D']));
	});
});
