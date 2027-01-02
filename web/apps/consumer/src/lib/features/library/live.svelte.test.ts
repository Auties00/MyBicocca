/* What a page says of bookings that got no answer (live.svelte.ts), on storage that is slow to say. */
import { flushSync } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { memoryLocks, memoryStorage, resetMemoryStorage } from '#lib/testing/memoryStorage.ts';

vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	...(await import('#lib/testing/memoryStorage.ts')).memoryIdb(),
	storageAnswered: vi.fn()
}));
/** Settles once no press is under way: at once, unless a test holds one. */
const pressOver = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('#lib/ui/steady.svelte.ts', async (original) => ({
	...(await original<typeof import('#lib/ui/steady.svelte.ts')>()),
	pressOver
}));
vi.mock('#lib/data/session.svelte.ts', () => ({ session: { current: { account: { id: 'a' } } } }));

const { storageAnswered, StorageNotAnswering } = await import('#lib/data/idb.ts');
const { bookings } = await import('./bookings.ts');
const { unclearBookings } = await import('./live.svelte.ts');
type Own = Parameters<typeof unclearBookings>[0];

const HOUR = 3_600_000;
const what = {
	library: 'Biblioteca Centrale',
	place: null,
	zone: 'Rossa',
	seat: 'R 1',
	start: new Date(Date.now() + HOUR),
	end: new Date(Date.now() + 2 * HOUR),
	duration: 60,
	email: 'student@example.org',
	linked: true
};
const own = {
	link: { email: what.email },
	reservations: { data: undefined, updatedAt: undefined }
} as unknown as Own;

let close: () => void;
beforeEach(async () => {
	resetMemoryStorage();
	Object.defineProperty(navigator, 'locks', { value: memoryLocks(), configurable: true });
	await bookings.send('a', { what, until: what.end.getTime() }, async () => 'lost', {
		answered: () => false,
		refused: () => false
	});
});
afterEach(() => close());

/** The page, which knows nothing of what was sent but what is kept. */
function page() {
	let unclear!: ReturnType<typeof unclearBookings>;
	close = $effect.root(() => {
		unclear = unclearBookings(own);
	});
	flushSync();
	return () => unclear.sent.map((one) => one.what.seat);
}

it('tells of one though a busy page hears from the storage late', async () => {
	memoryStorage().gate = {
		get 'get:vault'() {
			return new Promise<void>((done) => setTimeout(done, 2_500));
		}
	};
	const told = page();
	await vi.waitFor(() => expect(told()).toEqual(['R 1']), 7_000);
});

it('tells of one only once no press is under way', async () => {
	let lift!: () => void;
	pressOver.mockReturnValueOnce(new Promise<void>((resolve) => (lift = resolve)));
	const told = page();
	await vi.waitFor(() => expect(pressOver).toHaveBeenCalled(), 3_000);
	await new Promise((resolve) => setTimeout(resolve, 20));
	expect(told()).toEqual([]);
	lift();
	await vi.waitFor(() => expect(told()).toEqual(['R 1']), 3_000);
});

it('tells of one once storage that was given up on answers after all', async () => {
	let answer!: () => void;
	vi.mocked(storageAnswered).mockReturnValue(new Promise((done) => (answer = done)));
	memoryStorage().fail = { 'get:vault': () => new StorageNotAnswering() };
	const told = page();
	await vi.waitFor(() => expect(storageAnswered).toHaveBeenCalled(), 3_000);
	expect(told()).toEqual([]);
	memoryStorage().fail = {};
	answer();
	await vi.waitFor(() => expect(told()).toEqual(['R 1']), 3_000);
});

it('tells at once of one that only this tab knows of', async () => {
	resetMemoryStorage();
	const full = () => new DOMException('x', 'QuotaExceededError');
	memoryStorage().fail = { 'put:vault': full };
	const only = { ...what, seat: 'R 2' };
	await bookings.send('a', { what: only, until: what.end.getTime() }, async () => 'lost', {
		answered: () => false,
		refused: () => false
	});
	memoryStorage().gate = { 'get:vault': new Promise<void>(() => undefined) };
	const told = page();
	await vi.waitFor(() => expect(told()).toEqual(['R 2']), 6_000);
});
