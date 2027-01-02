/**
 * The form a course name takes to join what has no code in common: EasyBadge's records, a record
 * book row under another code, the programme's subjects of a student with no plan. Esse3 and
 * EasyStaff spell the same course with different case and spacing.
 */
export function normalizeSubjectName(name: string): string {
	return name.trim().replace(/\s+/g, ' ').toUpperCase();
}
