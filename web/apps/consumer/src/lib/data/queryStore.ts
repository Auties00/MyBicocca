import { deserialize, serialize } from './codec.ts';
import { guarded } from './accountWrites.ts';
import { silent as unanswered } from './silent.ts';
import { idbDelete, idbDeletePrefix, idbEntries, idbGet, idbPut, visit } from './idb.ts';
import type { PersistedEntry, QueryPersistence } from './queryCache.ts';
import { seal, unseal, type Sealed } from './vault.ts';

type Stored = { updatedAt: number; plain: string } | { updatedAt: number; sealed: Sealed };

/** Persisted queries, and stores that keep one record per key and read them back by prefix. */
export interface RecordPersistence extends QueryPersistence {
	/** `since`: the visit (idb.ts) of what the entry was worked out from; the present one by default. */
	write(key: string, entry: PersistedEntry, encrypted: boolean, since?: number): Promise<void>;
	/** The records under `prefix`, by key, leaving out any that `read` would not serve. */
	entries(prefix: string, encrypted: boolean): Promise<Array<[string, PersistedEntry]>>;
}

async function open(stored: Stored, encrypted: boolean): Promise<PersistedEntry | undefined> {
	if ('sealed' in stored) return { updatedAt: stored.updatedAt, data: await unseal(stored.sealed) };
	// A record written in the clear is never served to a query that wants encryption.
	if (encrypted) return undefined;
	return { updatedAt: stored.updatedAt, data: deserialize(stored.plain) };
}

/** Keeps persisted queries in IndexedDB, personal ones encrypted with the vault key. */
export const idbPersistence: RecordPersistence = {
	async read(key, encrypted) {
		const stored = await idbGet<Stored>('cache', key);
		return stored === undefined ? undefined : open(stored, encrypted);
	},

	// Nothing of an account that is signing out, sealed or fetched while its data goes (accountWrites.ts).
	write(key, entry, encrypted, since = visit()) {
		return guarded(
			key,
			async () => {
				const stored: Stored = encrypted
					? { updatedAt: entry.updatedAt, sealed: await seal(entry.data) }
					: { updatedAt: entry.updatedAt, plain: serialize(entry.data) };
				await idbPut('cache', key, stored, since);
			},
			undefined
		);
	},

	async remove(prefix) {
		// `prefix` itself and what lies under it, never a sibling that merely starts the same.
		await Promise.all([idbDelete('cache', prefix), idbDeletePrefix('cache', `${prefix}/`)]);
	},

	async entries(prefix, encrypted) {
		const stored = await idbEntries<Stored>('cache', `${prefix}/`);
		// A record the vault key no longer opens is left out, as `vault.entries` does.
		const opened = await Promise.allSettled(
			stored.map(async ([key, value]) => [key, await open(value, encrypted)] as const)
		);
		// The key gave no answer: nothing is known of the records, so none is left out as unreadable.
		const silent = opened.find(
			(result) => result.status === 'rejected' && unanswered(result.reason)
		);
		if (silent) throw (silent as PromiseRejectedResult).reason;
		return opened.flatMap((result) =>
			result.status === 'fulfilled' && result.value[1] !== undefined
				? [[result.value[0], result.value[1]] as [string, PersistedEntry]]
				: []
		);
	}
};
