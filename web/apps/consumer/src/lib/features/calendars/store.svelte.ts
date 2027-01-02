import { session } from '#lib/data/session.svelte.ts';
import type { ExternalCalendar, ViewSettings } from './model.ts';
import { alive, ExternalCalendarRecords, type RecordsView } from './records.ts';

export type { ViewPatch } from './records.ts';

/** An account's external calendars and how they show, as reactive state. */
export class ExternalCalendarsStore extends ExternalCalendarRecords {
	/** Every external calendar, deleted ones included. */
	all = $state.raw<ExternalCalendar[]>([]);
	views = $state.raw<ViewSettings[]>([]);
	/** Whether the stored records have been read. */
	loaded = $state(false);
	/** Whether {@link load} is done: the records read, and in the demo its calendars added. */
	settled = $state(false);
	/** Whether what is saved here ends with the tab, IndexedDB being unavailable. */
	volatile = $state(false);

	/** The external calendars the user added, in their order. */
	readonly calendars: ExternalCalendar[] = $derived(
		this.all.filter(alive).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
	);

	override async load(): Promise<void> {
		try {
			await super.load();
		} finally {
			this.settled = true;
		}
	}

	protected changed(view: RecordsView): void {
		this.all = view.calendars;
		this.views = view.views;
		this.loaded = view.loaded;
		this.volatile = view.volatile;
	}
}

/**
 * One per account signed in. A plain record, not reactive: nothing renders it, and a lookup from a
 * `$derived` that adds an account must not count as a state change.
 */
const byAccount: Record<string, ExternalCalendarsStore> = {};

/** The external calendars of a signed-in account: a lookup, safe in a `$derived`. */
export function externalCalendarsStore(accountId: string): ExternalCalendarsStore {
	byAccount[accountId] ??= new ExternalCalendarsStore(accountId);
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
