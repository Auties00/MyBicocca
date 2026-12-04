import type { CalendarColors, Swatch } from '#lib/features/calendar/palette.ts';
import { colorKeySwatch, type ColorKey } from './colors.ts';
import type { CalendarsState } from './importer.ts';
import {
	isEditable,
	systemCalendars,
	type CalendarFolder,
	type CalendarId,
	type CalendarSettings,
	type SystemSource,
	type UserCalendar
} from './model.ts';
import { alive, defaultsOf, settingsIndex } from './records.ts';

/** A calendar as the user sees it: its content, if it is the user's, and their settings for it. */
export interface CatalogCalendar {
	id: CalendarId;
	/** The built-in feed; null for the user's own calendars. */
	source: SystemSource | null;
	/** The user's calendar; null for a built-in one, which has no content of its own. */
	calendar: UserCalendar | null;
	colorKey: ColorKey | null;
	visible: boolean;
	/** Null too when the folder it named was deleted. */
	folderId: string | null;
	sortOrder: number;
	editable: boolean;
	recolorable: boolean;
}

/** Every calendar and folder the user has, and what the calendar view needs of them. */
export interface CalendarCatalog {
	/** The built-in calendars, then the user's, each by its order. */
	calendars: CatalogCalendar[];
	folders: CalendarFolder[];
	byId: ReadonlyMap<CalendarId, CatalogCalendar>;
	/** The calendars the user hid, whose events the calendar leaves out. */
	hidden: ReadonlySet<CalendarId>;
	/** The colours the user picked; a calendar without one keeps its default colours. */
	colors: CalendarColors;
}

const byOrder = (a: CatalogCalendar, b: CatalogCalendar) =>
	a.sortOrder - b.sortOrder ||
	(a.calendar?.name ?? '').localeCompare(b.calendar?.name ?? '') ||
	(a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The catalog of `state`, deleted records left out. */
export function calendarCatalog(state: CalendarsState): CalendarCatalog {
	const settings = settingsIndex(state.settings);
	const folders = state.folders.filter(alive).sort((a, b) => a.sortOrder - b.sortOrder);
	const folderIds = new Set(folders.map((folder) => folder.id));
	const entry = (
		id: CalendarId,
		source: SystemSource | null,
		calendar: UserCalendar | null,
		recolorable: boolean
	): CatalogCalendar => {
		const row: CalendarSettings = settings.get(id) ?? defaultsOf(id);
		return {
			id,
			source,
			calendar,
			colorKey: recolorable ? row.colorKey : null,
			visible: row.visible,
			folderId: row.folderId !== null && folderIds.has(row.folderId) ? row.folderId : null,
			sortOrder: row.sortOrder,
			editable: calendar !== null && isEditable(calendar),
			recolorable
		};
	};
	const system = systemCalendars
		.map((calendar) => entry(calendar.id, calendar.source, null, calendar.recolorable))
		.sort(byOrder);
	const own = state.calendars
		.filter(alive)
		.map((calendar) => entry(calendar.id, null, calendar, true))
		.sort(byOrder);
	const calendars = [...system, ...own];
	const colors = new Map<CalendarId, Swatch>();
	for (const calendar of calendars) {
		if (calendar.colorKey) colors.set(calendar.id, colorKeySwatch(calendar.colorKey));
	}
	return {
		calendars,
		folders,
		byId: new Map(calendars.map((calendar) => [calendar.id, calendar])),
		hidden: new Set(calendars.filter((calendar) => !calendar.visible).map(({ id }) => id)),
		colors
	};
}

export const emptyCatalog: CalendarCatalog = calendarCatalog({
	folders: [],
	calendars: [],
	settings: [],
	events: []
});
