/**
 * The form a course name takes to join Esse3, EasyStaff and the transcript, which spell the same
 * course with different case and spacing. Attendance has only names to join EasyBadge by.
 */
export function normalizeSubjectName(name: string): string {
	return name.trim().replace(/\s+/g, ' ').toUpperCase();
}

const VARIANT =
	/\s*(\(([^)]*)\)|\[([^\]]*)\]|\s-\s(LAB|LEZ|ESE|ESER|LABORATORIO|ESERCITAZIONI|TEORIA))\s*$/i;

/**
 * A course name without the part EasyStaff appends to tell its turni and groups apart:
 * "ANALISI E PROGETTO DI ALGORITMI (T1 LEZ + ESE + LAB)" and "INGEGNERIA DEL SOFTWARE - LAB" are
 * "ANALISI E PROGETTO DI ALGORITMI" and "INGEGNERIA DEL SOFTWARE", as the study plan names them.
 */
export function subjectBase(name: string): string {
	let base = name.trim();
	for (let match = VARIANT.exec(base); match; match = VARIANT.exec(base)) {
		base = base.slice(0, match.index).trim();
	}
	return base || name.trim();
}
