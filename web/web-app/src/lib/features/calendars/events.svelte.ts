import { getContext, hasContext, setContext } from 'svelte';
import type { UserEvent } from '#lib/features/calendar/model.ts';
import type { IsoDate } from '#lib/format/days.ts';
import { m } from '#lib/paraglide/messages.js';
import { saveCalendarFile } from '#lib/ui/files.ts';
import { toast } from '#lib/ui/toast.svelte.ts';
import {
	defaultCalendarId,
	defaultStart,
	duplicateForm,
	editTarget,
	eventDeletion,
	eventDrafts,
	eventProblems,
	formFor,
	hasProblems,
	newEventForm,
	sameEventForm,
	savedOccurrence,
	seriesRows,
	withStart,
	type EditScope,
	type EditTarget,
	type EventForm
} from './editor.ts';
import { calendarIcs, exportOrder } from './exporter.ts';
import type { CalendarsManager } from './manager.svelte.ts';
import { canAddEvents, newId, type UserCalendar, type UserEventSeries } from './model.ts';
import type { EventDraft } from './records.ts';

/** What saving an event writes through: the calendars store, or a fake of it in tests. */
export interface EventsWriter {
	createCalendar(input: { name: string }): Promise<UserCalendar>;
	saveEvents(drafts: readonly EventDraft[]): Promise<UserEventSeries[]>;
}

/** An open event editor: the form, what it edits, and what it started from. */
export class EventEditing {
	readonly target: EditTarget;
	readonly initial: EventForm;
	form: EventForm = $state() as EventForm;
	saving = $state(false);
	/** A save was tried: problems show from then on. */
	tried = $state(false);
	readonly dirty = $derived.by(() => !sameEventForm(this.initial, this.form));
	readonly problems = $derived.by(() => eventProblems(this.form));
	/** An existing event with nothing changed: there is nothing to save. */
	readonly idle = $derived.by(() => this.target.kind !== 'new' && !this.dirty);

	constructor(target: EditTarget, form: EventForm) {
		this.target = target;
		this.initial = form;
		this.form = structuredClone(form);
	}

	/** Moves the start; the end keeps the event's length. */
	setStart(date: IsoDate, time: string): void {
		this.form = withStart($state.snapshot(this.form) as EventForm, date, time);
	}

	/**
	 * Saves the form, creating the "Personale" calendar first when the user has none that takes
	 * events. Returns what was written; null when the form has a problem to fix.
	 */
	async save(writer: EventsWriter, personal: string): Promise<UserEventSeries[] | null> {
		this.tried = true;
		if (hasProblems(this.problems) || this.saving) return null;
		this.saving = true;
		try {
			const form = $state.snapshot(this.form) as EventForm;
			if (!form.calendarId) {
				// Kept in the form, so that trying again after a failed save makes no second one.
				form.calendarId = (await writer.createCalendar({ name: personal })).id;
				this.form.calendarId = form.calendarId;
			}
			const calendarId = form.calendarId;
			return await writer.saveEvents(eventDrafts(this.target, form, { newId, calendarId }));
		} finally {
			this.saving = false;
		}
	}
}

/** The edit or the deletion waiting for the user to say "Solo questo" or "Tutta la serie". */
export interface ScopeQuestion {
	action: 'edit' | 'delete';
	event: UserEvent;
	/** Whether the event repeats, so that the question has two answers. */
	recurring: boolean;
}

export interface EventActionsHooks {
	/** Today and the minute of it, where a new event starts by default. */
	now: () => { date: IsoDate; minutes: number };
	/** Shows the event a save wrote: its day, and its details when an event was open. */
	saved: (date: IsoDate, occurrenceId: string) => void;
	/** Closes the details of the event just deleted. */
	deleted: () => void;
}

/**
 * The user's events as the calendar edits them: the editor, the question asked before changing a
 * repeating event, deleting, duplicating and exporting. Create it while a component initializes.
 */
export class EventActions {
	readonly #manager: CalendarsManager;
	readonly #hooks: EventActionsHooks;

	/** Whether the editor is open. */
	open = $state(false);
	editing = $state.raw<EventEditing | null>(null);
	/** Whether the question about a repeating event, or the deletion's confirmation, is open. */
	asking = $state(false);
	question = $state.raw<ScopeQuestion | null>(null);
	scope = $state<EditScope>('only');

	constructor(manager: CalendarsManager, hooks: EventActionsHooks) {
		this.#manager = manager;
		this.#hooks = hooks;
	}

	/** The calendars a new event can go into, in the list's order. */
	readonly calendars = $derived.by(() =>
		this.#manager.catalog.calendars.flatMap((entry) =>
			entry.calendar && canAddEvents(entry.calendar) ? [entry.calendar] : []
		)
	);

	/** Whether the user may change `event`: it is theirs and its calendar takes changes. */
	canEdit(event: UserEvent): boolean {
		return this.#manager.catalog.byId.get(event.calendarId)?.editable === true;
	}

	#rows(): readonly UserEventSeries[] {
		return this.#manager.store?.state.events ?? [];
	}

	/** Opens the editor on a new event on `date`, from `minutes` when given. */
	create = (date: IsoDate, minutes?: number): void => {
		if (!this.#manager.store) return;
		const now = this.#hooks.now();
		const form = newEventForm({
			date,
			startMinutes: minutes ?? defaultStart(date, now.date, now.minutes),
			calendarId: defaultCalendarId(this.calendars, this.#manager.store.events)
		});
		this.#start({ kind: 'new' }, form);
	};

	/** Edits `event`; a repeating one asks first whether only that occurrence changes. */
	edit = (event: UserEvent): void => {
		if (!this.canEdit(event)) return;
		if (event.recurring) this.#ask('edit', event);
		else this.#editWith(event, 'all');
	};

	duplicate = (event: UserEvent): void => {
		const form = duplicateForm(this.#rows(), event);
		if (!form) return;
		if (!this.calendars.some((calendar) => calendar.id === form.calendarId)) {
			form.calendarId = defaultCalendarId(this.calendars, this.#manager.store?.events ?? []);
		}
		this.#start({ kind: 'new' }, form);
	};

	askDelete = (event: UserEvent): void => {
		if (this.canEdit(event)) this.#ask('delete', event);
	};

	/** Goes on with the edit or the deletion asked about. Throws when the deletion fails. */
	answer = async (): Promise<void> => {
		const question = this.question;
		if (!question) return;
		if (question.action === 'edit') {
			this.#editWith(question.event, this.scope);
			return;
		}
		await this.#delete(question.event, question.recurring ? this.scope : 'all');
	};

	/** Saves the editor's form and closes it once saved. */
	save = async (): Promise<void> => {
		const store = this.#manager.store;
		const editing = this.editing;
		if (!store || !editing) return;
		let saved: UserEventSeries[] | null;
		try {
			saved = await editing.save(store, m.calendars_event_personal());
		} catch {
			toast.error(m.calendars_failed());
			return;
		}
		if (!saved) return;
		this.open = false;
		toast.success(
			editing.target.kind === 'new' ? m.calendars_event_created() : m.calendars_event_updated()
		);
		const shown = savedOccurrence(editing.target, saved);
		if (shown) this.#hooks.saved(shown.date, shown.occurrenceId);
	};

	/** Saves the series of `event` as an .ics file. */
	exportIcs = (event: UserEvent): void => {
		const rows = seriesRows(this.#rows(), event.occurrenceId);
		if (rows.length === 0) return;
		const entry = this.#manager.catalog.byId.get(event.calendarId);
		// The file is named after the event; inside, the calendar keeps its own name, as on Android.
		const text = calendarIcs({
			name: entry?.calendar?.name ?? event.calendarName,
			colorKey: entry?.colorKey ?? null,
			events: [...rows].sort(exportOrder),
			dtstamp: Date.now()
		});
		saveCalendarFile(text, event.title.trim() || m.calendar_type_event());
	};

	#start(target: EditTarget, form: EventForm): void {
		this.editing = new EventEditing(target, form);
		this.open = true;
	}

	#ask(action: ScopeQuestion['action'], event: UserEvent): void {
		this.question = { action, event, recurring: event.recurring };
		this.scope = 'only';
		this.asking = true;
	}

	#editWith(event: UserEvent, scope: EditScope): void {
		const target = editTarget(this.#rows(), event.occurrenceId, scope);
		if (!target) {
			toast.error(m.calendar_event_gone());
			return;
		}
		this.#start(target, formFor(target));
	}

	async #delete(event: UserEvent, scope: EditScope): Promise<void> {
		const store = this.#manager.store;
		const deletion = eventDeletion(this.#rows(), event.occurrenceId, scope);
		if (!store || !deletion) return;
		if (deletion.save.length > 0) await store.saveEvents(deletion.save);
		if (deletion.remove.length > 0) await store.deleteEvents(deletion.remove);
		toast.success(m.calendars_event_deleted());
		this.#hooks.deleted();
	}
}

const contextKey = Symbol('event-actions');

/** Lets the event details below offer to edit, delete, duplicate and export the user's events. */
export function provideEventActions(actions: EventActions): void {
	setContext(contextKey, actions);
}

/** The event actions of the calendar around; none where events only show (the sign-in preview). */
export function eventActions(): EventActions | undefined {
	return hasContext(contextKey) ? getContext<EventActions>(contextKey) : undefined;
}
