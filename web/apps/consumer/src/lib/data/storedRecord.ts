import { storageAnswered, visit } from './idb.ts';
import { silent } from './silent.ts';
import { atMost } from './accountWrites.ts';
import { withLock } from './locks.ts';
import type { PersistedEntry } from './queryCache.ts';
import { idbPersistence, type RecordPersistence } from './queryStore.ts';

/** How long a write that got no answer waits before it is made again. */
export const RETRY_WRITE_MS = 5000;

export { silent };

/** A change to a record, kept until it is written. */
interface Change<T> {
	apply: (current: T | undefined) => T;
	made: number;
	/** The visit (idb.ts) it was made in. */
	visit: number;
	/** The `updatedAt` of its write that got no answer: made late, never, or still to come. */
	tried?: number;
}

/**
 * One stored record that is read before anything is written over it: a store the student adds to
 * (favourites, search history, a course selection). Storage that does not answer (idb.ts) is not
 * taken for an empty record: the changes made meanwhile are kept in memory and merged into what is
 * stored once it answers, and if it never does, nothing on disk is touched. A read that fails
 * otherwise (a record the vault key no longer opens) counts as nothing stored, as before.
 *
 * A change whose write got no answer, or made before the browser put the page aside, is written again
 * only over what is older than it. Where the record is that very write, made after all, or a newer one
 * (another page's), the change is dropped and the screen shows what is stored.
 */
export class StoredRecord<T> {
	#state: 'unread' | 'read' | 'unreadable' = 'unread';
	#stored: T | undefined;
	#reading: Promise<void> | undefined;
	#changes: Change<T>[] = [];
	readonly #onread: (stored: T | undefined) => void;

	constructor(
		readonly key: string,
		options: {
			encrypted?: boolean;
			/** Told what is stored at each good read, late ones included. */
			onread?: (stored: T | undefined) => void;
			/** Told when a change is not known to be saved: once, until one is saved again. */
			onunsaved?: () => void;
			persistence?: RecordPersistence;
			answered?: () => Promise<void>;
			/** Runs a write holding the record's lock across tabs (locks.ts). */
			lock?: (name: string, run: () => Promise<void>) => Promise<void>;
		} = {}
	) {
		const persistence = options.persistence ?? idbPersistence;
		const encrypted = options.encrypted ?? true;
		const answered = options.answered ?? storageAnswered;
		this.#onread = options.onread ?? (() => undefined);
		this.#onunsaved = options.onunsaved ?? (() => undefined);
		// `generation`: the read's number; one that a newer read followed says nothing any more.
		this.#read = (generation) =>
			persistence.read(key, encrypted).then(
				(entry) => {
					if (generation !== this.#generation) return;
					this.#state = 'read';
					this.#stored = entry?.data as T | undefined;
					// What is stored with the changes kept meanwhile: what the screen shows, and what is written next.
					this.#dropOutdated(entry);
					this.#onread(this.#changed(this.#stored));
				},
				(error: unknown) => {
					if (generation !== this.#generation) return;
					if (silent(error)) {
						this.#state = 'unreadable';
						// Read again once the storage answers, and write what was kept meanwhile; not where a
						// newer read was asked for meanwhile (`retry`), which tells for itself.
						void answered().then(() => {
							if (generation !== this.#generation) return;
							this.#reading = undefined;
							if (!this.#held) void this.#flush();
						});
						return;
					}
					this.#state = 'read';
					this.#stored = undefined;
				}
			);
		this.#write = (entry, since) => persistence.write(key, entry, encrypted, since);
		this.#fresh = () =>
			persistence.read(key, encrypted).catch((error: unknown) => {
				if (silent(error)) throw error;
				return undefined;
			});
		const lock = options.lock ?? ((name: string, run: () => Promise<void>) => withLock(name, run));
		this.#locked = (run) => lock(`record:${key}`, run);
		records.add(this as StoredRecord<unknown>);
	}

	readonly #read: (generation: number) => Promise<void>;
	/** The number of the last read asked for, and whether it has ended. */
	#generation = 0;
	#done = false;
	readonly #write: (entry: PersistedEntry, since: number) => Promise<void>;
	/** What is stored now, another tab's last write included. */
	readonly #fresh: () => Promise<PersistedEntry | undefined>;
	readonly #onunsaved: () => void;
	readonly #locked: (run: () => Promise<void>) => Promise<void>;

	/** Reads the record once (again after storage that did not answer answers). */
	load(): Promise<void> {
		if (this.#reading === undefined) {
			const generation = ++this.#generation;
			this.#done = false;
			this.#reading = this.#read(generation).finally(() => {
				if (generation === this.#generation) this.#done = true;
			});
		}
		return this.#reading;
	}

	/**
	 * As `load`, and once more where the last read got no answer and none is under way: a student's
	 * "Riprova", where the storage would answer a new read though not the one it left waiting. Each read
	 * waits as long as any (idb.ts). Never two at once, and a late answer to the one before changes
	 * nothing: what is kept to be merged stays kept, once.
	 */
	retry(): Promise<void> {
		if (this.#state !== 'unreadable' || !this.#done) return this.load();
		this.#reading = undefined;
		const reading = this.load();
		// As when the storage answers late: what was kept meanwhile is written, now that it can be read.
		void reading.then(() => {
			if (this.#state === 'read' && this.#changes.length && !this.#held) void this.#flush();
		});
		return reading;
	}

	/** Whether the record could not be read because the storage gave no answer. */
	get unreadable(): boolean {
		return this.#state === 'unreadable';
	}

	/**
	 * What is stored with the changes kept, once read: `data` undefined where nothing is stored. Undefined
	 * itself before the read, and while the storage gives no answer: not known, never taken for nothing.
	 */
	get value(): { data: T | undefined } | undefined {
		return this.#state === 'read' ? { data: this.#changed(this.#stored) } : undefined;
	}

	/** A change made on what is stored; written only after a good read, kept in memory until then. */
	async change(apply: (current: T | undefined) => T): Promise<void> {
		this.#changes.push({ apply, made: Date.now(), visit: visit() });
		// Held (its account signing out): kept, written on release, dropped by discard.
		if (this.#held) return;
		await this.#flush();
	}

	/** The write under way, if any (forgetRecords waits for it). */
	get writing(): Promise<void> | undefined {
		return this.#writing;
	}

	/** Stops writing (the account is signing out); the changes kept stay, the retry stops. */
	hold() {
		this.#held = true;
		clearTimeout(this.#retry);
		this.#retry = undefined;
	}

	/** Writes again after `hold`, what was kept included (the sign-out did not happen). */
	release() {
		this.#held = false;
		if (this.#changes.length) void this.#flush();
	}

	/** Drops what was kept, once the sign-out is done; the record stays held. */
	discard() {
		this.#changes = [];
		this.#discarded = true;
	}

	/** Whether its account signed out (`discard`): held for good, the record is of no more use. */
	get discarded(): boolean {
		return this.#discarded;
	}

	#discarded = false;

	/** `stored` with the changes kept. */
	#changed(stored: T | undefined): T | undefined {
		return this.#changes.reduce<T | undefined>((value, { apply }) => apply(value), stored);
	}

	/**
	 * Drops the changes tried before, or made before the page was put aside, where `entry` is of then or
	 * later (this class' head). Whether it dropped any.
	 */
	#dropOutdated(entry: PersistedEntry | undefined): boolean {
		const kept = this.#changes.filter((change) => {
			// Over what this page wrote last, a change made after it is no older for having waited.
			const untried = change.visit === visit() || entry?.updatedAt === this.#own;
			const asOf = change.tried ?? (untried ? undefined : change.made);
			if (entry === undefined || asOf === undefined || entry.updatedAt < asOf) return true;
			if (entry.updatedAt !== change.tried) this.#unsaved();
			return false;
		});
		const dropped = kept.length < this.#changes.length;
		this.#changes = kept;
		return dropped;
	}

	#unsaved() {
		if (!this.#told) this.#onunsaved();
		this.#told = true;
	}

	/** The `updatedAt` of the last write of this page's. */
	#own: number | undefined;
	#told = false;
	#held = false;
	#writing: Promise<void> | undefined;
	#retry: ReturnType<typeof setTimeout> | undefined;

	/** One write at a time: a change made while one is under way is written after it. */
	#flush(): Promise<void> {
		const after = this.#writing ?? Promise.resolve();
		const writing = after.then(() => this.#writeOnce());
		this.#writing = writing;
		void writing.finally(() => {
			if (this.#writing === writing) this.#writing = undefined;
		});
		return writing;
	}

	/**
	 * Writes the changes kept, applied to what is stored by now. They leave the queue only once
	 * written: storage that gives no answer keeps them all, a later change with them, and the record
	 * is written again on its own a moment later, not only at the next change.
	 */
	async #writeOnce(): Promise<void> {
		await this.load();
		if (this.#held || !this.#changes.length) return;
		if (this.#state !== 'read') return this.#unsaved();
		try {
			// Read again and written holding the record's lock, so that two tabs' changes (a star
			// in each) both stay rather than the last one's alone.
			await this.#locked(async () => {
				const since = visit();
				const entry = await this.#fresh();
				const dropped = this.#dropOutdated(entry);
				const changes = this.#changes.slice();
				const next = this.#changed(entry?.data as T | undefined);
				if (dropped) this.#onread(next);
				if (!changes.length) {
					this.#told = false;
					return;
				}
				// Later than what it is written over, whatever the clock did in between.
				const updatedAt = Math.max(Date.now(), (entry?.updatedAt ?? 0) + 1);
				this.#own = updatedAt;
				let refused = false;
				try {
					await this.#write({ data: next, updatedAt }, since);
				} catch (error) {
					if (silent(error)) {
						for (const change of changes) change.tried = updatedAt;
						throw error;
					}
					// Refused otherwise (no room): kept in memory as written, as before.
					refused = true;
				}
				// Written (a hold that came meanwhile changes nothing of that): what is stored now.
				this.#changes.splice(0, changes.length);
				this.#stored = next;
				if (refused) this.#unsaved();
				else this.#told = false;
			});
		} catch (error) {
			if (!silent(error)) throw error;
			if (this.#held) return;
			this.#unsaved();
			this.#retry ??= setTimeout(() => {
				this.#retry = undefined;
				void this.#flush();
			}, RETRY_WRITE_MS);
		}
	}
}

/** Every record made, to hold those of an account that signs out. */
const records = new Set<StoredRecord<unknown>>();

/**
 * Holds the records under `prefix` (an account's, as it signs out): nothing kept is written while
 * held, and the write under way has ended when this resolves. `release` lets them write again,
 * what they kept included, should the sign-out fail; `discard` drops what they kept once it is done.
 */
export async function holdRecords(prefix: string): Promise<{ release(): void; discard(): void }> {
	const held = [...records].filter(
		(record) => record.key === prefix || record.key.startsWith(`${prefix}/`)
	);
	for (const record of held) record.hold();
	// A write that never ends keeps the sign-out waiting 5 s at most.
	await atMost(Promise.allSettled(held.map((record) => record.writing)));
	return {
		release: () => held.forEach((record) => record.release()),
		discard: () => held.forEach((record) => record.discard())
	};
}
