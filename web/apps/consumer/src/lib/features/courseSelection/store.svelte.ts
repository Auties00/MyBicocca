import { careerKey } from '#lib/data/keys.ts';
import { keyString } from '#lib/data/queryCache.ts';
import { StoredRecord } from '#lib/data/storedRecord.ts';
import { session } from '#lib/data/session.svelte.ts';
import { tellUnsaved } from '#lib/data/unsaved.ts';
import type { SavedCourse } from './model.ts';
import { parseSelection } from './selection.ts';

/**
 * The courses a student chose for one career, with the split of each. Kept encrypted on
 * this browser under the account's prefix, so signing out wipes it with the account's other data.
 * `undefined` means never saved: the calendar then shows the default selection.
 */
export class CourseSelectionStore {
	/** The saved selection; undefined until read, and for a career that never saved one. */
	saved = $state.raw<SavedCourse[] | undefined>();
	/* Read before written: storage that does not answer keeps the saved selection only in memory (storedRecord.ts). */
	readonly #record: StoredRecord<unknown>;

	constructor(accountId: string, careerId: number) {
		this.#record = new StoredRecord(
			keyString(
				careerKey({ account: { id: accountId }, career: { id: careerId } }, 'courses.selection')
			),
			{
				// What is stored, or the selection saved meanwhile (storedRecord.ts).
				onread: (stored) => {
					this.saved = parseSelection(stored);
				},
				onunsaved: tellUnsaved
			}
		);
	}

	/** Reads the stored selection, once; one saved before it arrives wins over it. */
	load(): Promise<SavedCourse[] | undefined> {
		return this.#record.load().then(() => this.saved);
	}

	/** Keeps the selection; storage that refuses it leaves it for this visit only. */
	async save(courses: readonly SavedCourse[]): Promise<void> {
		const saved = [...courses];
		this.saved = saved;
		await this.#record.change(() => saved).catch(() => undefined);
	}
}

/**
 * One per account and career. A plain record, not reactive: nothing renders it, and a lookup from
 * a `$derived` that adds a store must not count as a state change.
 */
const stores: Record<string, CourseSelectionStore> = {};

/** The saved selection of a career of a signed-in account: a lookup, safe in a `$derived`. */
export function selectionStore(scope: {
	account: { id: string };
	career: { id: number };
}): CourseSelectionStore {
	const key = `${scope.account.id}/${scope.career.id}`;
	stores[key] ??= new CourseSelectionStore(scope.account.id, scope.career.id);
	return stores[key];
}

/* Forgets the selections of an account signed out: its stored ones went with its other data. */
$effect.root(() => {
	$effect(() => {
		const signedIn = new Set(session.accounts.map((account) => account.id));
		for (const key of Object.keys(stores)) {
			if (!signedIn.has(key.slice(0, key.indexOf('/')))) delete stores[key];
		}
	});
});
