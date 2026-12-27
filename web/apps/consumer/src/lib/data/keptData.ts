import { StorageNotAnswering } from './idb.ts';
import { cache, setQueryData, type QueryOptions } from './query.svelte.ts';
import { keyString, type QueryKey } from './queryCache.ts';
import { StoredRecord } from './storedRecord.ts';
import { tellUnsaved } from './unsaved.ts';

/**
 * Data that no service lists and only this browser keeps (desk bookings, how far a recording was
 * watched): read before anything is written over it (storedRecord.ts), and shown through a query that
 * never writes it itself. Storage that is slow or gives no answer (idb.ts) leaves the data unknown,
 * never empty: the query fails as the storage did, and loads again once it answers. A change made
 * meanwhile is kept in memory and merged into what is stored, there and in another tab, once it can be
 * read; one that can't be saved is told (`tellUnsaved`), and fails nothing.
 */
export class KeptData<T> {
	readonly #record: StoredRecord<T>;

	constructor(
		readonly key: QueryKey,
		/** What there is where nothing is stored. */
		readonly empty: () => T | Promise<T>
	) {
		this.#record = new StoredRecord<T>(keyString(key), {
			// A read, late ones included: the query shows what is stored, with the changes made here.
			onread: () => void cache.refresh(key),
			onunsaved: tellUnsaved
		});
	}

	/** Whether its account signed out: a sign-in again under the same id reads anew. */
	get gone(): boolean {
		return this.#record.discarded;
	}

	/** The query that shows it: kept in memory only, the storage being the record's. */
	query(): QueryOptions<T> {
		return {
			key: this.key,
			load: () => this.read(),
			policy: { staleMs: Number.POSITIVE_INFINITY }
		};
	}

	/**
	 * What is stored, with the changes made here: read again where the last read got no answer (a
	 * "Riprova", the page shown again).
	 *
	 * @throws StorageNotAnswering While the storage gives no answer: it is not known.
	 */
	async read(): Promise<T> {
		await this.#record.retry();
		const value = this.#record.value;
		if (value === undefined) throw new StorageNotAnswering();
		return value.data ?? (await this.empty());
	}

	/**
	 * Changes what is stored, as it stands when written. It neither fails nor waits for the storage:
	 * shown at once where the data is known, written once it is read.
	 */
	async change(apply: (current: T) => T): Promise<void> {
		const empty = await this.empty();
		void this.#record.change((stored) => apply(stored ?? empty)).catch(tellUnsaved);
		const value = this.#record.value;
		if (value !== undefined) setQueryData<T>(this.key, () => value.data ?? empty);
	}
}

const kept = new Map<string, KeptData<unknown>>();

/** The one {@link KeptData} of `key` in this tab, while its account stays signed in. */
export function keptData<T>(key: QueryKey, empty: () => T | Promise<T>): KeptData<T> {
	const name = keyString(key);
	let data = kept.get(name);
	if (data === undefined || data.gone) {
		data = new KeptData<T>(key, empty) as KeptData<unknown>;
		kept.set(name, data);
	}
	return data as KeptData<T>;
}
