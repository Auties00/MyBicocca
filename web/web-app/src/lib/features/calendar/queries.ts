import { academicYear } from '#lib/data/academicYear.ts';
import { careerKey } from '#lib/data/keys.ts';
import { invalidate, policies, type QueryOptions } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import {
	activeSelection,
	lessonProgrammes,
	programmeCells,
	selectedEditions
} from '#lib/features/courseSelection/queries.ts';
import { applySplit, courseCells } from '#lib/features/courseSelection/timetable.ts';
import {
	coveringMondays,
	firstOfMonth,
	lastOfMonth,
	toJsDate,
	type YearMonth
} from '#lib/format/days.ts';
import { lessonFromCell } from './mappers.ts';
import type { LessonEvent } from './model.ts';

/*
 * Bookings, the e-learning courses and their deadlines, the library seats and the desk
 * appointments are other features' queries, imported where they are used: one cache entry per SDK
 * call, whoever asks. The lessons derive from the course selection's reads;
 * `careerKey(scope, 'calendar')` covers them, which is what an exam booking invalidates.
 */

/** Every calendar source is fresh for ten minutes, as on Android. */
const CALENDAR = policies.fresh(10);

const LESSONS = 'lessons.v2';

/**
 * One month of lessons of the selected courses. A course shows the edition of the month's
 * academic year, whichever year the student took it in: an overdue exam gets this year's
 * lessons. Its lessons are looked for in the timetables of the career's programme (its own, for a
 * course added from another programme) and of the programmes that teach its partitions (the
 * host's, for a shared course), a week at a time, then narrowed to the student's split. A month
 * EasyStaff has no timetable for is empty.
 */
export function lessonsQuery(scope: SessionScope, month: YearMonth): QueryOptions<LessonEvent[]> {
	return {
		key: careerKey(scope, 'calendar', LESSONS, month),
		load: async () => {
			const first = firstOfMonth(month);
			const last = lastOfMonth(month);
			const year = academicYear(toJsDate(first));
			const editions = await selectedEditions(scope, await activeSelection(scope), year);
			if (editions.length === 0) return [];
			const cells = (
				await programmeCells(
					scope,
					year,
					editions.flatMap(({ course, partitions }) => lessonProgrammes(scope, course, partitions)),
					coveringMondays(month)
				)
			).filter((cell) => cell.date >= first && cell.date <= last);
			const lessons = new Map<string, LessonEvent>();
			for (const { saved, course, partitions } of editions) {
				const matched = applySplit(
					courseCells({ code: course.code, partitions }, cells),
					saved,
					partitions
				);
				for (const { cell, partition } of matched) {
					const lesson = lessonFromCell(cell, course, partition);
					if (!lessons.has(lesson.id)) lessons.set(lesson.id, lesson);
				}
			}
			return [...lessons.values()];
		},
		policy: CALENDAR
	};
}

/** Reloads the lessons of every month, as after the student changed the courses they follow. */
export function reloadLessons(scope: SessionScope): void {
	invalidate(careerKey(scope, 'calendar', LESSONS));
}
