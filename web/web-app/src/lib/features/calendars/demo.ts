import { DemoCourses } from '#lib/demo/persona.ts';
import { addDays, startOfWeek, type IsoDate } from '#lib/format/days.ts';
import type { ColorKey } from './colors.ts';
import type { BundlePlan } from './importer.ts';
import {
	newId as randomId,
	ROME_ZONE,
	type CalendarFolder,
	type CalendarSettings,
	type UserCalendar,
	type UserEventSeries
} from './model.ts';
import { formatRule } from './recurrence.ts';

/*
 * The demo student's own calendars, the same as Android's demo: study sessions for a course up to
 * its exam, the gym in a "Personale" folder and an all-day deadline. Dates follow today, so the
 * current week always shows them. The store writes them once per demo account.
 */

export function demoRecords(
	today: IsoDate,
	now: number,
	newId: () => string = randomId
): BundlePlan {
	const stamp = new Date(now).toISOString();
	const created = { createdAt: stamp, updatedAt: stamp, deletedAt: null };

	const folder: CalendarFolder = {
		id: newId(),
		name: 'Personale',
		sortOrder: 0,
		collapsed: false,
		...created
	};
	const calendar = (name: string): UserCalendar => ({
		id: newId(),
		kind: 'LOCAL',
		name,
		description: null,
		ownerId: null,
		origin: null,
		...created
	});
	const study = calendar('Studio');
	const gym = calendar('Palestra');
	const settings = (
		calendarId: string,
		colorKey: ColorKey | null,
		sortOrder: number,
		folderId: string | null
	): CalendarSettings => ({
		calendarId,
		colorKey,
		visible: true,
		folderId,
		sortOrder,
		updatedAt: stamp
	});

	const event = (
		fields: Pick<UserEventSeries, 'calendarId' | 'title' | 'startDate' | 'endDate'> &
			Partial<UserEventSeries>
	): UserEventSeries => {
		const id = newId();
		return {
			id,
			uid: `${id}@mybicocca`,
			notes: null,
			location: null,
			url: null,
			course: null,
			allDay: false,
			startTime: null,
			endTime: null,
			timeZone: ROME_ZONE,
			rrule: null,
			exDates: [],
			seriesId: null,
			recurrenceDate: null,
			status: 'CONFIRMED',
			sequence: 0,
			...created,
			...fields
		};
	};
	const weekly = (byDay: ('MO' | 'TU' | 'WE' | 'TH' | 'FR')[], until: IsoDate | null = null) =>
		formatRule({ freq: 'WEEKLY', interval: 1, byDay, byMonthDay: null, count: null, until });

	// The series start weeks ago, on a day of their rule, so earlier weeks show them too.
	const studyStart = addDays(startOfWeek(addDays(today, -14)), 1);
	const gymStart = startOfWeek(addDays(today, -21));
	const { algorithms } = DemoCourses;
	return {
		folders: [folder],
		calendars: [study, gym],
		settings: [
			// No colour: each study session takes its course's.
			settings(study.id, null, 0, null),
			settings(gym.id, 'green', 1, folder.id)
		],
		events: [
			event({
				calendarId: study.id,
				title: 'Studio Algoritmi',
				location: 'Biblioteca Centrale',
				course: { activityCode: algorithms.code, name: algorithms.name },
				startDate: studyStart,
				endDate: studyStart,
				startTime: '17:00',
				endTime: '19:00',
				// Up to the day before the algorithms exam.
				rrule: weekly(['TU', 'TH'], addDays(today, 12))
			}),
			event({
				calendarId: gym.id,
				title: 'Palestra',
				startDate: gymStart,
				endDate: gymStart,
				startTime: '19:00',
				endTime: '20:30',
				rrule: weekly(['MO', 'WE', 'FR'])
			}),
			event({
				calendarId: study.id,
				title: 'Consegna tesina',
				startDate: addDays(today, 4),
				endDate: addDays(today, 4),
				allDay: true
			})
		]
	};
}
