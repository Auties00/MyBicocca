import { beforeAll, describe, expect, it, vi } from 'vitest';

const writes: string[] = [];

/* The browser's storage answers nothing: every read and write fails as idb.ts fails them then. */
vi.mock('#lib/data/idb.ts', async (importOriginal) => {
	const original = await importOriginal<typeof import('#lib/data/idb.ts')>();
	const notAnswering = async () => {
		throw new original.StorageNotAnswering();
	};
	return {
		...original,
		idbGet: notAnswering,
		idbEntries: notAnswering,
		idbPut: async (store: string, key: string) => {
			writes.push(`${store}/${key}`);
			throw new original.StorageNotAnswering();
		},
		idbDelete: async (store: string, key: string) => {
			writes.push(`delete ${store}/${key}`);
			throw new original.StorageNotAnswering();
		},
		idbDeletePrefix: async (store: string, prefix: string) => {
			writes.push(`delete ${store}/${prefix}*`);
			throw new original.StorageNotAnswering();
		},
		idbVolatile: notAnswering
	};
});

describe('a session whose storage does not answer', () => {
	let session: typeof import('./session.svelte.ts').session;
	let layouts: { load: () => Promise<void> }[];
	// The session's module and all it imports compile on first import: slow on a busy machine.
	beforeAll(async () => {
		({ session } = await import('./session.svelte.ts'));
		layouts = [
			await import('../../routes/(app)/+layout.ts'),
			await import('../../routes/login/+layout.ts')
		];
	}, 120_000);

	it('is neither signed in nor out: nothing is decided, nothing written, and the pages say so', async () => {
		await session.load();
		expect(session.storageNotAnswering).toBe(true);
		// Not loaded: nothing that waits for the accounts (the app lock's forgetting, the redirect
		// to sign in) takes "none" for an answer.
		expect(session.loaded).toBe(false);
		expect(session.accounts).toEqual([]);
		expect(writes).toEqual([]);
	});

	it('sends neither the app nor the sign-in pages on, but to the error page that says so', async () => {
		await session.load();
		for (const { load } of layouts)
			await expect(load()).rejects.toMatchObject({
				status: 503,
				body: { storageNotAnswering: true }
			});
	});

	it('signs out of nothing, and says it could not: the accounts it could not read are left as they are', async () => {
		await session.load();
		const { StorageNotAnswering } = await import('#lib/data/idb.ts');
		await expect(session.signOut('any')).rejects.toBeInstanceOf(StorageNotAnswering);
		expect(writes).toEqual([]);
	});
});
