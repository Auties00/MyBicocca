import { academicYearLabel } from '#lib/data/academicYear.ts';
import { bareCode } from '#lib/features/elearning/courseCode.ts';
import { formatGradeValue } from '#lib/format/grades.ts';
import { italianTitleCase } from '#lib/format/names.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import { rankedPeriod } from './editions.ts';
import type { PlanCourse, SplitSelection } from './model.ts';
import type { CourseSpace, SpaceRole } from './moodle.ts';
import { chosenOptions, partitionLabel, type SplitOption } from './partitions.ts';
import type { CourseYearGroup } from './plan.ts';
import type { FoundCourse } from './search.ts';
import { spaceTitle } from './spaces.ts';

/** A course's name as the app shows it: Esse3 writes them in capitals. */
export function courseName(name: string): string {
	const trimmed = name.trim();
	return trimmed === trimmed.toLocaleUpperCase('it-IT') ? italianTitleCase(trimmed) : trimmed;
}

/** "Superato · 28", "Frequentato", "Pianificato", "Non iniziato". */
export function statusLabel(course: Pick<PlanCourse, 'status' | 'grade' | 'cumLaude'>): string {
	switch (course.status) {
		case 'passed':
			return course.grade === null
				? m.courses_status_passed()
				: m.courses_status_passed_grade({
						grade: formatGradeValue({ value: course.grade, cumLaude: course.cumLaude })
					});
		case 'attended':
			return m.courses_status_attended();
		case 'planned':
			return m.courses_status_planned();
		case 'not_started':
			return m.courses_status_not_started();
	}
}

/** "1°" in Italian, "1st" in English. */
function ordinal(value: number): string {
	if (getLocale() === 'it') return `${value}°`;
	const tens = value % 100;
	const suffix = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][value % 10] ?? 'th');
	return `${value}${suffix}`;
}

/** "2° anno", "2nd year": the year of the degree a student is in. */
export function courseYearLabel(courseYear: number): string {
	return m.courses_year_group({ ordinal: ordinal(courseYear) });
}

/** "2° anno", or "Altre attività" for the activities tied to no year of the degree. */
export function yearGroupTitle(group: Pick<CourseYearGroup, 'courseYear'>): string {
	return group.courseYear <= 0 ? m.courses_year_other() : courseYearLabel(group.courseYear);
}

/** "2024/25 · 3 selezionati": a year's academic year and how many of its courses are checked. */
export function yearGroupSummary(
	group: Pick<CourseYearGroup, 'academicYear'>,
	selected: number
): string {
	const count = m.courses_year_selected({ count: selected });
	return group.academicYear > 0 ? `${academicYearLabel(group.academicYear)} · ${count}` : count;
}

/** "1° semestre", "Annuale", "2° semestre"; null for any other `partCod`. */
export function periodLabel(period: string | undefined): string | null {
	switch (period) {
		case 'S1':
			return m.courses_period_first();
		case 'S2':
			return m.courses_period_second();
		case 'A1':
			return m.courses_period_year();
		default:
			return null;
	}
}

/**
 * The line under a course's name: when it is taught, then what the transcript says of it, or the
 * programme that offers it for a course added from another one.
 */
export function courseLine(
	course: Pick<PlanCourse, 'status' | 'grade' | 'cumLaude' | 'added'> & { semester: number }
): string {
	const origin =
		course.added === undefined
			? statusLabel(course)
			: course.added.programName && courseName(course.added.programName);
	return [periodLabel(rankedPeriod(course.semester)), origin].filter((part) => part).join(' · ');
}

/** "Statistica · 1° semestre, 2° semestre": the programme and periods of a course a search found. */
export function foundCourseLine(course: Pick<FoundCourse, 'programName' | 'periods'>): string {
	const periods = course.periods.map(periodLabel).filter((label) => label !== null);
	return [course.programName && courseName(course.programName), periods.join(', ')]
		.filter((part) => part)
		.join(' · ');
}

function groupText(kind: 'exercise' | 'lab' | 'field' | 'other', letter: string): string {
	switch (kind) {
		case 'exercise':
			return m.courses_partition_exercise({ letter });
		case 'lab':
			return m.courses_partition_lab({ letter });
		case 'field':
			return m.courses_partition_field({ letter });
		case 'other':
			return m.courses_partition_group({ letter });
	}
}

/** A partition in words: "Turno 1", "Cognomi A-L", "Bergamo", "Laboratorio · gruppo B". */
export function partitionText(partition: SplitOption): string {
	const label = partitionLabel(partition);
	switch (label.type) {
		case 'turno':
			return label.group === null
				? m.courses_partition_turno({ number: label.number })
				: m.courses_partition_turno_group({ number: label.number, group: label.group });
		case 'single':
			return m.courses_partition_single();
		case 'none':
			return m.courses_partition_none();
		case 'surnames':
			return m.courses_partition_surnames({ range: label.range });
		case 'site':
			return label.name;
		case 'group':
			return groupText(label.kind, label.letter);
		case 'text':
			return label.text;
	}
}

/** The chosen split of a course in one line, or null while nothing is chosen. */
export function splitText(
	options: readonly SplitOption[],
	selection: SplitSelection
): string | null {
	const chosen = chosenOptions(options, selection);
	return chosen.length === 0 ? null : chosen.map(partitionText).join(', ');
}

function spaceRoleLabel(role: SpaceRole, suffix: string | null): string {
	switch (role) {
		case 'base':
			return m.courses_elearning_role_base();
		case 'module':
			return m.courses_elearning_role_module();
		case 'variant':
			return m.courses_elearning_role_variant({ suffix: suffix ?? '' });
		case 'host':
			return m.courses_elearning_role_host();
	}
}

/**
 * How a Moodle space is worded under its course's heading. The title is what its name adds to
 * the course's ("Turno 1"), else what it is to the course ("Spazio del corso"); the detail is
 * its code as the catalog lists it, after what a module or a host is when the title doesn't say.
 */
export function spaceLabels(
	course: string,
	space: Pick<CourseSpace, 'role' | 'suffix' | 'course'>
): { title: string; detail: string } {
	const role = spaceRoleLabel(space.role, space.suffix);
	const code = bareCode(space.course.shortName);
	const added = spaceTitle(course, courseName(space.course.name));
	if (added === null) return { title: role, detail: code };
	const named = space.role === 'module' || space.role === 'host';
	return { title: added, detail: named ? `${role} · ${code}` : code };
}
