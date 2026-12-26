import { v4 as randomUUID } from 'uuid';
import { academicYear } from '#lib/data/academicYear.ts';
import { DemoExternalCalendars } from '#lib/demo/persona.ts';
import { entryId, externalCalendarId, type ExternalCalendar, type ViewSettings } from './model.ts';

/*
 * The demo student's external calendars: one a classmate shared (lessons only) and one of another
 * programme with its exam dates, as Android's demo has them. The store writes them once per demo
 * account.
 */
export function demoExternalCalendars(
	now: number,
	newId: () => string = () => randomUUID()
): { calendars: ExternalCalendar[]; views: ViewSettings[] } {
	const stamp = new Date(now).toISOString();
	const year = academicYear(new Date(now));
	const calendars = DemoExternalCalendars.map((calendar, index): ExternalCalendar => ({
		...calendar.definition(year),
		id: newId(),
		kind: calendar.kind,
		programName: calendar.programName,
		sortOrder: index,
		createdAt: stamp,
		updatedAt: stamp,
		deletedAt: null
	}));
	const views = calendars.map((calendar, index): ViewSettings => ({
		id: entryId(externalCalendarId(calendar.id), 'lesson'),
		colorKey: DemoExternalCalendars[index].colorKey,
		updatedAt: stamp
	}));
	return { calendars, views };
}
