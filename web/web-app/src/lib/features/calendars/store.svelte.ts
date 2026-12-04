import { session } from '#lib/data/session.svelte.ts';
import type { CalendarsState } from './importer.ts';
import type {
	CalendarFolder,
	CalendarId,
	CalendarSettings,
	UserCalendar,
	UserEventSeries
} from './model.ts';
import { alive, CalendarRecords, defaultsOf, settingsIndex, type RecordsView } from './records.ts';

export {
	CalendarsStoreError,
	TOMBSTONE_TTL_MS,
	type CalendarsFailure,
	type EventDraft,
	type SettingsPatch
} from './records.ts';

/** An account's calendars, folders, settings and events, as reactive state. */
export class CalendarsStore extends CalendarRecords {
	/** Every record, deleted ones included, as the importer and backups need them. */
	state = $state.raw<CalendarsState>({ folders: [], calendars: [], settings: [], events: [] });
	/** Whether the stored records have been read. */
	loaded = $state(false);
	/** Whether what is saved here ends with the tab, IndexedDB being unavailable. */
	volatile = $state(false);

	readonly calendars: UserCalendar[] = $derived(this.state.calendars.filter(alive));
	readonly folders: CalendarFolder[] = $derived(this.state.folders.filter(alive));
	readonly events: UserEventSeries[] = $derived(this.state.events.filter(alive));
	readonly #settings = $derived(settingsIndex(this.state.settings));

	/** How the user sees `calendarId`: its stored settings, else the defaults. */
	settingsOf(calendarId: CalendarId): CalendarSettings {
		return this.#settings.get(calendarId) ?? defaultsOf(calendarId);
	}

	protected changed(view: RecordsView): void {
		this.state = view.state;
		this.loaded = view.loaded;
		this.volatile = view.volatile;
	}
}

/**
 * One per account signed in. A plain record, not reactive: nothing renders it, and a lookup from a
 * `$derived` that adds an account must not count as a state change.
 */
const byAccount: Record<string, CalendarsStore> = {};

/** The calendars of a signed-in account: a lookup, safe in a `$derived`. */
export function calendarsStore(accountId: string): CalendarsStore {
	byAccount[accountId] ??= new CalendarsStore(accountId);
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
