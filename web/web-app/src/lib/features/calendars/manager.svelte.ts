import { session } from '#lib/data/session.svelte.ts';
import { sourceName } from '#lib/features/calendar/format.ts';
import { m } from '#lib/paraglide/messages.js';
import { toast } from '#lib/ui/toast.svelte.ts';
import { calendarCatalog, emptyCatalog, type CatalogCalendar } from './catalog.ts';
import {
	calendarForm,
	folderForm,
	nameProblem,
	saveCalendar,
	saveFolder,
	sameCalendarForm,
	sameFolderForm,
	type CalendarForm,
	type CalendarsWriter,
	type FolderForm
} from './forms.ts';
import type { CalendarFolder, CalendarId } from './model.ts';
import { calendarSections, showOnly } from './sections.ts';
import { calendarsStore, type CalendarsStore } from './store.svelte.ts';
import { CalendarExport, CalendarImport, type ExportPreset } from './transfer.svelte.ts';

/** The name a calendar shows under: the user's own, or the feed's for a university one. */
export function calendarName(entry: CatalogCalendar): string {
	return entry.calendar?.name ?? (entry.source ? sourceName(entry.source) : '');
}

/** An open calendar editor: the form, and what it started from. */
export class CalendarEditing {
	/** Null for a calendar being created. */
	readonly entry: CatalogCalendar | null;
	readonly initial: CalendarForm;
	form: CalendarForm = $state({ name: '', colorKey: null, folderId: null });
	saving = $state(false);
	/** A save was tried: a problem with the name shows from then on. */
	tried = $state(false);
	readonly dirty = $derived.by(() => !sameCalendarForm(this.initial, this.form));
	/** University calendars keep the feed's name, which needs no checking. */
	readonly problem = $derived.by(() =>
		this.entry?.calendar === null ? null : nameProblem(this.form.name)
	);
	/** An existing calendar with nothing changed: there is nothing to save. */
	readonly idle = $derived.by(() => this.entry !== null && !this.dirty);

	constructor(
		catalog: Parameters<typeof calendarForm>[0],
		entry: CatalogCalendar | null,
		folderId: string | null = null
	) {
		this.entry = entry;
		this.initial = calendarForm(catalog, entry, folderId);
		this.form = { ...this.initial };
	}

	/** Saves the form; false when it has a problem to fix or the write failed. */
	async save(writer: CalendarsWriter): Promise<boolean> {
		this.tried = true;
		if (this.problem !== null || this.saving) return false;
		this.saving = true;
		try {
			await saveCalendar(writer, this.entry, this.initial, this.form);
			toast.success(this.entry ? m.calendars_updated() : m.calendars_created());
			return true;
		} catch {
			toast.error(m.calendars_failed());
			return false;
		} finally {
			this.saving = false;
		}
	}
}

/** An open folder editor. */
export class FolderEditing {
	/** Null for a folder being created. */
	readonly folder: CalendarFolder | null;
	readonly initial: FolderForm;
	form: FolderForm = $state({ name: '', members: [] });
	saving = $state(false);
	tried = $state(false);
	readonly dirty = $derived.by(() => !sameFolderForm(this.initial, this.form));
	readonly problem = $derived(nameProblem(this.form.name));
	readonly idle = $derived.by(() => this.folder !== null && !this.dirty);
	/** The folder an earlier save created before failing: saving again updates it. */
	#created: CalendarFolder | null = null;

	constructor(catalog: Parameters<typeof folderForm>[0], folder: CalendarFolder | null) {
		this.folder = folder;
		this.initial = folderForm(catalog, folder);
		this.form = { ...this.initial, members: [...this.initial.members] };
	}

	toggle(id: CalendarId, member: boolean): void {
		const others = this.form.members.filter((existing) => existing !== id);
		this.form.members = member ? [...others, id] : others;
	}

	async save(writer: CalendarsWriter): Promise<boolean> {
		this.tried = true;
		if (this.problem !== null || this.saving) return false;
		this.saving = true;
		try {
			const created = this.#created;
			const initial = created ? { ...this.initial, name: created.name } : this.initial;
			await saveFolder(writer, this.folder ?? created, initial, this.form, (folder) => {
				this.#created = folder;
			});
			toast.success(this.folder ? m.calendars_folder_updated() : m.calendars_folder_created());
			return true;
		} catch {
			toast.error(m.calendars_failed());
			return false;
		} finally {
			this.saving = false;
		}
	}
}

/** What the Calendari sheet shows: the list, or an editor pushed over it. */
export type CalendarsPage =
	| { kind: 'list' }
	| { kind: 'calendar'; editing: CalendarEditing }
	| { kind: 'folder'; editing: FolderEditing };

/** A deletion waiting for the user to confirm it. */
export type PendingDelete =
	| { kind: 'calendar'; entry: CatalogCalendar; events: number }
	| { kind: 'folder'; folder: CalendarFolder };

const listPage: CalendarsPage = { kind: 'list' };

/**
 * The user's calendars as the calendar list and the Calendari sheet handle them: the catalog
 * grouped for display, visibility changes applied on the spot, and the sheet's page and the
 * deletion it asks about. Create it while a component initializes.
 */
export class CalendarsManager {
	readonly store: CalendarsStore | undefined = $derived(
		session.current ? calendarsStore(session.current.account.id) : undefined
	);
	readonly catalog = $derived(this.store ? calendarCatalog(this.store.state) : emptyCatalog);
	readonly sections = $derived(calendarSections(this.catalog));
	readonly loaded = $derived(this.store?.loaded ?? false);
	/** What is saved ends with the tab: the list warns about it. */
	readonly volatile = $derived(this.store?.volatile ?? false);
	readonly anyHidden = $derived(this.catalog.hidden.size > 0);
	/** Whether the user has calendars of their own yet. */
	readonly hasOwn = $derived(this.catalog.calendars.some((calendar) => calendar.source === null));

	/** Whether the Calendari sheet is open. */
	open = $state(false);
	page = $state.raw<CalendarsPage>(listPage);
	/**
	 * The editors are pages over the list, which back returns to. False where the list is on the
	 * page itself (settings): an editor then opens alone, and back closes it.
	 */
	readonly listed: boolean;
	deleting = $state(false);
	pendingDelete = $state.raw<PendingDelete | null>(null);
	/** Whether the import dialog is open, and its files. */
	importing = $state(false);
	imports = $state.raw<CalendarImport | null>(null);
	/** Whether the export dialog is open, and its choices. */
	exporting = $state(false);
	exports = $state.raw<CalendarExport | null>(null);

	constructor(options: { listed?: boolean } = {}) {
		this.listed = options.listed ?? true;
		$effect(() => {
			void this.store?.load();
		});
	}

	showList = (): void => {
		this.page = listPage;
		this.open = true;
	};

	/** Opens the editor of calendar `id`, or of a new calendar (in `folderId`) when null. */
	editCalendar = (id: CalendarId | null, folderId: string | null = null): void => {
		const entry = id === null ? null : (this.catalog.byId.get(id) ?? null);
		if (id !== null && !entry) return;
		this.page = { kind: 'calendar', editing: new CalendarEditing(this.catalog, entry, folderId) };
		this.open = true;
	};

	editFolder = (id: string | null): void => {
		const folder =
			id === null ? null : (this.catalog.folders.find((item) => item.id === id) ?? null);
		if (id !== null && !folder) return;
		this.page = { kind: 'folder', editing: new FolderEditing(this.catalog, folder) };
		this.open = true;
	};

	/** Opens the import dialog in place of the Calendari sheet, so two sheets never stack. */
	showImport = (): void => {
		this.open = false;
		this.imports = new CalendarImport(this);
		this.importing = true;
	};

	/** Opens the export dialog, on `preset`'s format and calendars. */
	showExport = (preset: ExportPreset = {}): void => {
		this.open = false;
		this.exports = new CalendarExport(this, preset);
		this.exporting = true;
	};

	/** Leaves an editor: to the list beneath it, or closing the sheet where there is none. */
	back = (): void => {
		if (this.listed) this.page = listPage;
		else this.open = false;
	};

	/** Saves the editor on screen and leaves it once saved. */
	save = async (): Promise<void> => {
		const store = this.store;
		if (!store || this.page.kind === 'list') return;
		if (await this.page.editing.save(store)) this.back();
	};

	setVisible = (ids: readonly CalendarId[], visible: boolean): void => {
		if (ids.length > 0) void this.#write((store) => store.updateSettings(ids, { visible }));
	};

	showOnly = (id: CalendarId): void => {
		const { hide, show } = showOnly(this.catalog, id);
		void this.#write(async (store) => {
			if (show.length > 0) await store.updateSettings(show, { visible: true });
			if (hide.length > 0) await store.updateSettings(hide, { visible: false });
		});
	};

	showAll = (): void => this.setVisible([...this.catalog.hidden], true);

	setCollapsed = (folderId: string, collapsed: boolean): void => {
		void this.#write((store) => store.updateFolder(folderId, { collapsed }));
	};

	askDeleteCalendar = (id: CalendarId): void => {
		const entry = this.catalog.byId.get(id);
		if (!entry?.editable) return;
		const events = (this.store?.events ?? []).filter(
			(event) => event.calendarId === id && event.seriesId === null
		).length;
		this.pendingDelete = { kind: 'calendar', entry, events };
		this.deleting = true;
	};

	askDeleteFolder = (id: string): void => {
		const folder = this.catalog.folders.find((item) => item.id === id);
		if (!folder) return;
		this.pendingDelete = { kind: 'folder', folder };
		this.deleting = true;
	};

	/** Runs the deletion confirmed; an editor of what went closes with it. Throws when it fails. */
	confirmDelete = async (): Promise<void> => {
		const pending = this.pendingDelete;
		const store = this.store;
		if (!pending || !store) return;
		if (pending.kind === 'calendar') {
			await store.deleteCalendar(pending.entry.id);
			toast.success(m.calendars_deleted());
		} else {
			await store.deleteFolder(pending.folder.id);
			toast.success(m.calendars_folder_deleted());
		}
		const page = this.page;
		const gone =
			(page.kind === 'calendar' &&
				pending.kind === 'calendar' &&
				page.editing.entry?.id === pending.entry.id) ||
			(page.kind === 'folder' &&
				pending.kind === 'folder' &&
				page.editing.folder?.id === pending.folder.id);
		if (gone) this.back();
	};

	async #write(change: (store: CalendarsStore) => Promise<unknown>): Promise<void> {
		if (!this.store) return;
		try {
			await change(this.store);
		} catch {
			toast.error(m.calendars_failed());
		}
	}
}
