import { accountKey } from '#lib/data/keys.ts';
import { keyString } from '#lib/data/queryCache.ts';
import { StoredRecord } from '#lib/data/storedRecord.ts';
import { session } from '#lib/data/session.svelte.ts';
import { tellUnsaved } from '#lib/data/unsaved.ts';

type Choices = Readonly<Record<number, boolean>>;

/**
 * The courses an account starred here. Moodle's own flag is only the default: a refresh of the
 * course list never overwrites a choice made in the app (Android loses them at the next sync).
 * Kept encrypted under the account's prefix, so signing out wipes them with its other data.
 */
export class AccountFavourites {
	/** Course id → starred, for the courses starred or unstarred here. */
	choices = $state.raw<Choices>({});
	/* Read before written: storage that does not answer never has its choices written over (storedRecord.ts). */
	readonly #record: StoredRecord<Choices>;

	constructor(accountId: string) {
		this.#record = new StoredRecord(
			keyString(accountKey({ id: accountId }, 'elearning.favourites')),
			{
				// What is stored with the choices made meanwhile (storedRecord.ts).
				onread: (stored) => {
					if (stored && typeof stored === 'object') this.choices = { ...stored };
				},
				onunsaved: tellUnsaved
			}
		);
	}

	/** Reads the stored choices, once; a choice made before they arrive wins over them. */
	load(): Promise<void> {
		return this.#record.load();
	}

	/** Whether a course is starred: the choice made here, else Moodle's flag. */
	has(course: { id: number; moodleFavourite: boolean }): boolean {
		return this.choices[course.id] ?? course.moodleFavourite;
	}

	/** Stars or unstars courses: every edition of a teaching at once, from the list. */
	async set(ids: readonly number[], favourite: boolean): Promise<void> {
		const chosen: Record<number, boolean> = {};
		for (const id of ids) chosen[id] = favourite;
		this.choices = { ...this.choices, ...chosen };
		await this.#record
			.change((stored) => ({ ...(stored && typeof stored === 'object' ? stored : {}), ...chosen }))
			.catch(() => undefined);
	}
}

/**
 * One per account signed in. A plain record, not reactive: nothing renders it, and a lookup from a
 * `$derived` that adds an account must not count as a state change.
 */
const byAccount: Record<string, AccountFavourites> = {};

/** The favourites of a signed-in account: a lookup, safe in a `$derived`. */
export function favouritesOf(accountId: string): AccountFavourites {
	byAccount[accountId] ??= new AccountFavourites(accountId);
	return byAccount[accountId];
}

/*
 * Follows the accounts signed in: reads each one's choices once, and forgets those of an account
 * signed out, whose stored choices went with the rest of its data.
 */
$effect.root(() => {
	$effect(() => {
		const signedIn = new Set(session.accounts.map((account) => account.id));
		for (const id of Object.keys(byAccount)) if (!signedIn.has(id)) delete byAccount[id];
		for (const id of signedIn) void favouritesOf(id).load();
	});
});
