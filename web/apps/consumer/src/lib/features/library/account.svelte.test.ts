import { beforeEach, describe, expect, it, vi } from 'vitest';
import { storageAnswered, StorageNotAnswering, visit } from '#lib/data/idb.ts';
import { vault } from '#lib/data/vault.ts';
import { libraryLinks } from './account.svelte.ts';

/** The page's window: there before the module is, which watches it from then on. */
const view = vi.hoisted(
	() => (globalThis.window = new EventTarget() as Window & typeof globalThis)
);
vi.mock('#lib/data/vault.ts', () => ({ vault: { get: vi.fn(), set: vi.fn() } }));
vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	storageAnswered: vi.fn(),
	visit: vi.fn()
}));

describe('the link to the library account', () => {
	/* The device's own record is there and read once for all; `link` is what is stored of the student's. */
	const storing = (link?: object) =>
		(async (key: string) =>
			key.endsWith('/library') ? link : { deviceId: 'device', apiKey: 'key' }) as typeof vault.get;

	beforeEach(() => {
		vi.mocked(vault.get).mockReset().mockImplementation(storing());
		vi.mocked(vault.set).mockReset().mockResolvedValue(undefined);
		vi.mocked(storageAnswered).mockReset().mockResolvedValue(undefined);
		vi.mocked(visit).mockReset().mockReturnValue(0);
	});

	const settled = async (id: string) => {
		expect(libraryLinks.of({ id })).toBeUndefined();
		await vi.waitFor(() => expect(libraryLinks.of({ id })).toBeDefined(), 3000);
		return libraryLinks.of({ id });
	};

	it('is none for a student who never made one', async () => {
		expect(await settled('new')).toMatchObject({ auth: undefined, expired: false });
	});

	it('counts as none where the vault cannot be read, so the pages do not wait for it', async () => {
		vi.mocked(vault.get).mockRejectedValue(new Error('blocked'));
		expect(await settled('unreadable')).toEqual({ email: null, auth: undefined, expired: false });
	});

	describe('while the storage is only slow', () => {
		const linked = { email: 'm.rossi@campus.unimib.it', authToken: 'token', expired: false };

		it('is not known, never none, and is read again once the storage answers', async () => {
			const answer = Promise.withResolvers<void>();
			vi.mocked(storageAnswered).mockReturnValue(answer.promise);
			vi.mocked(vault.get).mockRejectedValue(new StorageNotAnswering());
			const account = { id: 'slow' };
			expect(libraryLinks.of(account)).toBeUndefined();
			await vi.waitFor(() => expect(libraryLinks.unanswered(account)).toEqual({ asking: false }));
			expect(libraryLinks.of(account)).toBeUndefined();
			vi.mocked(vault.get).mockImplementation(storing(linked));
			answer.resolve();
			await vi.waitFor(() => expect(libraryLinks.of(account)?.auth).toBeDefined(), 3000);
			expect(libraryLinks.of(account)?.email).toBe(linked.email);
			expect(libraryLinks.unanswered(account)).toBeUndefined();
		});

		it('is read again after the page was left while it was first read', async () => {
			vi.mocked(vault.get)
				.mockImplementation(storing(linked))
				.mockRejectedValueOnce(new StorageNotAnswering());
			const account = { id: 'left' };
			expect(libraryLinks.of(account)).toBeUndefined();
			await vi.waitFor(() => expect(libraryLinks.of(account)?.auth).toBeDefined(), 3000);
			expect(libraryLinks.unanswered(account)).toBeUndefined();
		});

		it('is none where the storage has none and only keeps nothing', async () => {
			vi.mocked(vault.set).mockRejectedValue(new StorageNotAnswering());
			expect(await settled('unwritten')).toEqual({ email: null, auth: undefined, expired: false });
			expect(vi.mocked(vault.get).mock.calls.length).toBeLessThanOrEqual(2);
		});

		it('is read again, not taken for none, where the page was left before it was written', async () => {
			vi.mocked(vault.set).mockImplementationOnce(async () => {
				// Linked in another page meanwhile.
				vi.mocked(visit).mockReturnValue(1);
				vi.mocked(vault.get).mockImplementation(storing(linked));
				throw new StorageNotAnswering();
			});
			expect((await settled('elsewhere'))?.auth).toBeDefined();
		});

		it('is read again when the student asks, one read at a time', async () => {
			vi.mocked(storageAnswered).mockReturnValue(new Promise(() => undefined));
			vi.mocked(vault.get).mockRejectedValue(new StorageNotAnswering());
			const account = { id: 'asked' };
			await libraryLinks.ask(account);
			vi.mocked(vault.get).mockClear().mockImplementation(storing(linked));
			const asked = libraryLinks.ask(account);
			expect(libraryLinks.unanswered(account)).toEqual({ asking: true });
			expect(libraryLinks.ask(account)).toBe(asked);
			await asked;
			expect(libraryLinks.of(account)?.auth).toBeDefined();
			expect(vi.mocked(vault.get).mock.calls.filter(([key]) => key.includes('asked'))).toHaveLength(
				1
			);
		});
	});

	it('is not said to be without an answer, nor read after that, under a press', async () => {
		const account = { id: 'pressed' };
		vi.mocked(storageAnswered).mockReturnValue(new Promise(() => undefined));
		vi.mocked(vault.get).mockRejectedValue(new StorageNotAnswering());
		view.dispatchEvent(new Event('pointerdown'));
		await libraryLinks.ask(account);
		expect(libraryLinks.unanswered(account)).toBeUndefined();
		view.dispatchEvent(new Event('click'));
		await vi.waitFor(() => expect(libraryLinks.unanswered(account)).toEqual({ asking: false }));

		vi.mocked(vault.get).mockImplementation(storing());
		view.dispatchEvent(new Event('pointerdown'));
		await libraryLinks.ask(account);
		expect(libraryLinks.of(account)).toBeUndefined();
		expect(libraryLinks.unanswered(account)).toEqual({ asking: true });
		view.dispatchEvent(new Event('click'));
		await vi.waitFor(() => expect(libraryLinks.of(account)).toBeDefined());
		expect(libraryLinks.unanswered(account)).toBeUndefined();
	});

	it('counts as none where the vault is full', async () => {
		vi.mocked(vault.set).mockRejectedValue(new DOMException('full', 'QuotaExceededError'));
		expect(await settled('full')).toEqual({ email: null, auth: undefined, expired: false });
	});
});
