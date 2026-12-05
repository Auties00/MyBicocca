import { session } from '#lib/data/session.svelte.ts';
import type { UserFolder, ViewSettings } from './model.ts';
import { alive, FolderRecords, type RecordsView } from './records.ts';

export type { ViewPatch } from './records.ts';

/** An account's folders and how they show, as reactive state. */
export class FoldersStore extends FolderRecords {
	/** Every folder, deleted ones included. */
	all = $state.raw<UserFolder[]>([]);
	views = $state.raw<ViewSettings[]>([]);
	/** Whether the stored records have been read. */
	loaded = $state(false);
	/** Whether what is saved here ends with the tab, IndexedDB being unavailable. */
	volatile = $state(false);

	/** The folders the user made, in their order. */
	readonly folders: UserFolder[] = $derived(
		this.all.filter(alive).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
	);

	protected changed(view: RecordsView): void {
		this.all = view.folders;
		this.views = view.views;
		this.loaded = view.loaded;
		this.volatile = view.volatile;
	}
}

/**
 * One per account signed in. A plain record, not reactive: nothing renders it, and a lookup from a
 * `$derived` that adds an account must not count as a state change.
 */
const byAccount: Record<string, FoldersStore> = {};

/** The folders of a signed-in account: a lookup, safe in a `$derived`. */
export function foldersStore(accountId: string): FoldersStore {
	byAccount[accountId] ??= new FoldersStore(accountId);
	return byAccount[accountId];
}

/* Forgets the stores of an account signed out: its records went with the rest of its data. */
$effect.root(() => {
	$effect(() => {
		const signedIn = session.accounts.map((account) => account.id);
		for (const id of Object.keys(byAccount)) {
			if (signedIn.includes(id)) continue;
			byAccount[id].close();
			delete byAccount[id];
		}
	});
});
