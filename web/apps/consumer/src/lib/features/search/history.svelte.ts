import { accountKey } from '#lib/data/keys.ts';
import { keyString } from '#lib/data/queryCache.ts';
import { StoredRecord } from '#lib/data/storedRecord.ts';
import type { PaletteItem } from '#lib/shell/palette.svelte.ts';
import { UNRECORDED, isHistory, recordPick, type HistoryEntry } from './history.ts';

/**
 * What an account searched and opened. Kept encrypted under the account's prefix, so signing out
 * wipes it with the account's other data.
 */
export class SearchHistory {
	entries = $state.raw<HistoryEntry[]>([]);
	/** What the last clear removed, until it is restored or the palette closes. */
	cleared = $state.raw<HistoryEntry[]>();
	/* Read before written: storage that does not answer never has its history written over (storedRecord.ts). */
	readonly #record: StoredRecord<HistoryEntry[]>;
	#clearedStored: HistoryEntry[] | undefined;

	constructor(accountId: string) {
		this.#record = new StoredRecord(keyString(accountKey({ id: accountId }, 'search.history')), {
			// What is stored with the changes made meanwhile (storedRecord.ts): picks, removals, a clear.
			onread: (stored) => {
				if (isHistory(stored)) this.entries = stored;
			}
		});
	}

	/** Reads the stored history, once; what is recorded before it arrives comes first. */
	load(): Promise<void> {
		return this.#record.load();
	}

	record(item: PaletteItem, query: string): void {
		if (item.id.startsWith(UNRECORDED)) return;
		const entry: HistoryEntry = { query, id: item.id, title: item.title, at: Date.now() };
		if (item.subtitle) entry.subtitle = item.subtitle;
		if (item.href) entry.href = item.href;
		this.cleared = undefined;
		this.entries = recordPick(this.entries, entry);
		this.#change((stored) => recordPick(stored, entry));
	}

	/** Forgets every pick of one row. */
	async remove(id: string): Promise<void> {
		await this.load();
		this.entries = this.entries.filter((entry) => entry.id !== id);
		this.#change((stored) => stored.filter((entry) => entry.id !== id));
	}

	async clear(): Promise<void> {
		await this.load();
		this.cleared = this.entries;
		this.entries = [];
		// What the clear removed from storage, for an undo: the stored list may hold more than the screen.
		this.#change((stored) => {
			this.#clearedStored = stored;
			return [];
		});
	}

	/** Brings back what the last clear removed. */
	restore(): void {
		if (this.cleared === undefined) return;
		const back = this.cleared;
		this.entries = back;
		this.#change(() => this.#clearedStored ?? back);
		this.cleared = undefined;
	}

	/** A change on what is stored, merged into it once it has been read. */
	#change(apply: (stored: HistoryEntry[]) => HistoryEntry[]): void {
		void this.#record
			.change((stored) => apply(isHistory(stored) ? stored : []))
			.catch(() => undefined);
	}
}

/**
 * One per account signed in. A plain record, not reactive: a lookup from a `$derived` that adds
 * an account must not count as a state change.
 */
const byAccount: Record<string, SearchHistory> = {};

export function historyOf(accountId: string): SearchHistory {
	byAccount[accountId] ??= new SearchHistory(accountId);
	return byAccount[accountId];
}

/** Drops the histories of accounts no longer signed in: their stored copy went with them. */
export function keepHistories(accountIds: readonly string[]): void {
	for (const id of Object.keys(byAccount)) if (!accountIds.includes(id)) delete byAccount[id];
}
