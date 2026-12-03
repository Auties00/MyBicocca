import { academicYearLabel } from '#lib/data/academicYear.ts';
import { formatGradeValue } from '#lib/format/grades.ts';
import { italianTitleCase } from '#lib/format/names.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import type { PlanCourse, SplitSelection } from './model.ts';
import type { SpaceRole } from './moodle.ts';
import { chosenOptions, partitionLabel, type SplitOption } from './partitions.ts';
import type { CourseYearGroup } from './plan.ts';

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

/** "2° anno · 2024/25": a year of the degree with the academic year it was offered in. */
export function yearGroupLabel(
	group: Pick<CourseYearGroup, 'courseYear' | 'academicYear'>
): string {
	if (group.courseYear <= 0) return m.courses_year_other();
	const number = ordinal(group.courseYear);
	return group.academicYear > 0
		? m.courses_year_group_with_year({
				ordinal: number,
				year: academicYearLabel(group.academicYear)
			})
		: m.courses_year_group({ ordinal: number });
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

/** What a Moodle space is to its course, for the line under its name; null for the base space. */
export function spaceRoleLabel(
	role: SpaceRole,
	suffix: string | null,
	own: boolean
): string | null {
	switch (role) {
		case 'base':
			return null;
		case 'module':
			return m.courses_elearning_role_module();
		case 'variant':
			return own && suffix !== null
				? m.courses_elearning_role_yours()
				: m.courses_elearning_role_variant({ suffix: suffix ?? '' });
		case 'host':
			return m.courses_elearning_role_host();
	}
}
