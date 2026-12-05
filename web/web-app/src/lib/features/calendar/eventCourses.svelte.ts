import { academicYear, academicYearLabel } from '#lib/data/academicYear.ts';
import { query } from '#lib/data/query.svelte.ts';
import { leadScope } from '#lib/data/careerInView.svelte.ts';
import { enrolledSpacesQuery } from '#lib/features/courseSelection/queries.ts';
import { toJsDate } from '#lib/format/days.ts';
import { m } from '#lib/paraglide/messages.js';
import type { CalendarEvent } from './model.ts';
import { pageScope } from '#lib/features/careers/scope.svelte.ts';

/** An e-learning course of an event's course, as the course picker lists it. */
export interface EventCourse {
	id: number;
	name: string;
	/** "2025/26", or "2025/26 · T1" for a module's or a stream's own space. */
	label: string;
	hidden: boolean;
}

/**
 * The e-learning courses the student follows for the course of a lesson, an exam or an event of
 * the user's linked to a course, found by the course's `adCod` in Moodle's shortnames: those of
 * the edition of the event's academic year, the student's own first. Create it while a component
 * initializes.
 */
export class EventCourses {
	readonly list: EventCourse[];

	constructor(event: () => CalendarEvent | undefined) {
		const spaces = query(() => {
			const scope = leadScope();
			const shown = event();
			if (!scope || !shown?.activityCode) return undefined;
			if (shown.source !== 'lesson' && shown.source !== 'exam') {
				return undefined;
			}
			return enrolledSpacesQuery(scope, shown.activityCode, academicYear(toJsDate(shown.date)));
		});
		this.list = $derived(
			(spaces.data ?? []).map((space) => {
				const year = academicYearLabel(space.year);
				return {
					id: space.id,
					name: space.name,
					label:
						space.suffix === null ? year : m.courses_space_edition({ year, suffix: space.suffix }),
					hidden: space.hidden
				};
			})
		);
	}
}
