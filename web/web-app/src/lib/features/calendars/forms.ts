import type { CalendarCatalog, CatalogCalendar } from './catalog.ts';
import { nextFreeColorKey, type ColorKey } from './colors.ts';
import type { CalendarFolder, CalendarId, UserCalendar } from './model.ts';
import type { SettingsPatch } from './records.ts';

/** The longest name a calendar or folder takes. */
export const NAME_MAX = 60;

export type NameProblem = 'required' | 'too-long';

export function nameProblem(name: string): NameProblem | null {
	const trimmed = name.trim();
	if (trimmed === '') return 'required';
	return trimmed.length > NAME_MAX ? 'too-long' : null;
}

/** What the calendar editor changes: the name of the user's calendars, and how any of them looks. */
export interface CalendarForm {
	name: string;
	colorKey: ColorKey | null;
	folderId: string | null;
}

/**
 * The form for `entry`, or for a new calendar when null: that one takes the colour no calendar of
 * the user's has yet, and starts in `folderId` when it is created from a folder.
 */
export function calendarForm(
	catalog: CalendarCatalog,
	entry: CatalogCalendar | null,
	folderId: string | null = null
): CalendarForm {
	if (entry) {
		return {
			name: entry.calendar?.name ?? '',
			colorKey: entry.colorKey,
			folderId: entry.folderId
		};
	}
	const own = catalog.calendars.filter((calendar) => calendar.source === null);
	return {
		name: '',
		colorKey: nextFreeColorKey(own.map((calendar) => calendar.colorKey)),
		folderId: catalog.folders.some((folder) => folder.id === folderId) ? folderId : null
	};
}

export function sameCalendarForm(a: CalendarForm, b: CalendarForm): boolean {
	return a.name.trim() === b.name.trim() && a.colorKey === b.colorKey && a.folderId === b.folderId;
}

/** What a form's save writes through: the calendars store, or a fake of it in tests. */
export interface CalendarsWriter {
	createCalendar(input: {
		name: string;
		colorKey?: ColorKey | null;
		folderId?: string | null;
	}): Promise<UserCalendar>;
	updateCalendar(id: CalendarId, patch: { name?: string }): Promise<void>;
	updateSettings(ids: readonly CalendarId[], patch: SettingsPatch): Promise<void>;
	createFolder(name: string): Promise<CalendarFolder>;
	updateFolder(id: string, patch: { name?: string }): Promise<void>;
}

/**
 * Writes what changed from `initial` to `form`: creates the calendar when `entry` is null, renames
 * it only when the user may, and touches its settings only for what differs. Returns its id.
 */
export async function saveCalendar(
	writer: CalendarsWriter,
	entry: CatalogCalendar | null,
	initial: CalendarForm,
	form: CalendarForm
): Promise<CalendarId> {
	if (!entry) {
		const created = await writer.createCalendar({
			name: form.name,
			colorKey: form.colorKey,
			folderId: form.folderId
		});
		return created.id;
	}
	if (entry.editable && form.name.trim() !== initial.name.trim()) {
		await writer.updateCalendar(entry.id, { name: form.name });
	}
	const patch: SettingsPatch = {};
	if (entry.recolorable && form.colorKey !== initial.colorKey) patch.colorKey = form.colorKey;
	if (form.folderId !== initial.folderId) patch.folderId = form.folderId;
	if (Object.keys(patch).length > 0) await writer.updateSettings([entry.id], patch);
	return entry.id;
}

/** What the folder editor changes: its name, and which calendars are in it. */
export interface FolderForm {
	name: string;
	/** In the catalog's order. */
	members: CalendarId[];
}

export function folderForm(catalog: CalendarCatalog, folder: CalendarFolder | null): FolderForm {
	return {
		name: folder?.name ?? '',
		members: folder
			? catalog.calendars
					.filter((calendar) => calendar.folderId === folder.id)
					.map((calendar) => calendar.id)
			: []
	};
}

export function sameFolderForm(a: FolderForm, b: FolderForm): boolean {
	return (
		a.name.trim() === b.name.trim() &&
		a.members.length === b.members.length &&
		a.members.every((id) => b.members.includes(id))
	);
}

/**
 * Writes what changed from `initial` to `form`, creating the folder when `folder` is null and
 * handing it to `created` at once, so a save that fails after that does not create it again. A
 * calendar added leaves whatever folder it was in; one taken out goes to no folder. Returns its id.
 */
export async function saveFolder(
	writer: CalendarsWriter,
	folder: Pick<CalendarFolder, 'id'> | null,
	initial: FolderForm,
	form: FolderForm,
	created?: (folder: CalendarFolder) => void
): Promise<string> {
	let id: string;
	if (folder) {
		id = folder.id;
		if (form.name.trim() !== initial.name.trim())
			await writer.updateFolder(id, { name: form.name });
	} else {
		const made = await writer.createFolder(form.name);
		created?.(made);
		id = made.id;
	}
	const added = form.members.filter((member) => !initial.members.includes(member));
	const removed = initial.members.filter((member) => !form.members.includes(member));
	if (added.length > 0) await writer.updateSettings(added, { folderId: id });
	if (removed.length > 0) await writer.updateSettings(removed, { folderId: null });
	return id;
}
