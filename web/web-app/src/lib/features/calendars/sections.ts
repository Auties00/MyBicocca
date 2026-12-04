import { sourceSwatches, type Swatch } from '#lib/features/calendar/palette.ts';
import type { CalendarCatalog, CatalogCalendar } from './catalog.ts';
import { colorKeySwatch } from './colors.ts';
import type { CalendarFolder, CalendarId } from './model.ts';

/**
 * How the calendar list groups the catalog: the university's calendars, then the user's folders,
 * then the user's calendars outside any folder. A folder can hold calendars of either kind.
 */
export type CalendarSection =
	| { kind: 'university'; id: 'university'; calendars: CatalogCalendar[] }
	| { kind: 'folder'; id: string; folder: CalendarFolder; calendars: CatalogCalendar[] }
	| { kind: 'other'; id: 'other'; calendars: CatalogCalendar[] };

/** Whether all, some or none of a group's calendars show; a folder's checkbox reads it. */
export type GroupVisibility = 'all' | 'some' | 'none';

/** The sections of `catalog`; the two fixed ones only when something is in them, folders always. */
export function calendarSections(catalog: CalendarCatalog): CalendarSection[] {
	const folders = new Map<string, CatalogCalendar[]>(
		catalog.folders.map((folder) => [folder.id, []])
	);
	const university: CatalogCalendar[] = [];
	const other: CatalogCalendar[] = [];
	for (const calendar of catalog.calendars) {
		const folder = calendar.folderId === null ? undefined : folders.get(calendar.folderId);
		if (folder) folder.push(calendar);
		else if (calendar.source) university.push(calendar);
		else other.push(calendar);
	}
	const sections: CalendarSection[] = [];
	if (university.length > 0)
		sections.push({ kind: 'university', id: 'university', calendars: university });
	for (const folder of catalog.folders) {
		sections.push({ kind: 'folder', id: folder.id, folder, calendars: folders.get(folder.id)! });
	}
	if (other.length > 0) sections.push({ kind: 'other', id: 'other', calendars: other });
	return sections;
}

export function groupVisibility(calendars: readonly CatalogCalendar[]): GroupVisibility {
	const shown = calendars.filter((calendar) => calendar.visible).length;
	return shown === 0 ? 'none' : shown === calendars.length ? 'all' : 'some';
}

/** The calendars to hide so that only `id` shows, and whether `id` itself needs showing. */
export function showOnly(
	catalog: CalendarCatalog,
	id: CalendarId
): { hide: CalendarId[]; show: CalendarId[] } {
	return {
		hide: catalog.calendars
			.filter((calendar) => calendar.id !== id && calendar.visible)
			.map((calendar) => calendar.id),
		show: catalog.hidden.has(id) ? [id] : []
	};
}

/**
 * The colour `entry` shows in, or null where its events take their course's colours: lessons, and
 * the user's calendars without a colour of their own.
 */
export function calendarSwatch(entry: CatalogCalendar): Swatch | null {
	if (entry.colorKey) return colorKeySwatch(entry.colorKey);
	if (entry.source === null || entry.source === 'lesson') return null;
	return sourceSwatches[entry.source];
}
