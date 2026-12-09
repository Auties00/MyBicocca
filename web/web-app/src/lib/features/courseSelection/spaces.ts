import type { CourseSpace } from './moodle.ts';

type Space = Pick<CourseSpace, 'role' | 'own' | 'course'>;

const folded = (text: string) => text.trim().replace(/\s+/g, ' ').toLocaleLowerCase('it-IT');

/* What sets a space's own words apart from the course's name: " - ", ": ", a dash of any length. */
const SEPARATORS = /^[\s\-\u2013\u2014:\u00b7,/|]+/;

/**
 * What a space's Moodle name adds to its course's, for a row under the course's heading:
 * "Turno 1" of "Linguaggi di Programmazione - Turno 1". Null when the space is named as the
 * course; a name that doesn't start with the course's (a host's, a module's own) is kept whole.
 */
export function spaceTitle(courseName: string, spaceName: string): string | null {
	const course = folded(courseName);
	const space = spaceName.trim().replace(/\s+/g, ' ');
	if (folded(space) === course) return null;
	if (!folded(space).startsWith(course)) return space;
	const rest = space.slice(course.length);
	/* "Analisi Matematica II" is not "Analisi Matematica I" with something added. */
	if (!SEPARATORS.test(rest)) return space;
	const added = rest.replace(SEPARATORS, '');
	const bare = /^\(([^()]+)\)$/.exec(added)?.[1] ?? added;
	return bare === '' ? null : bare;
}

/** Whether the course is taught by another one, whose spaces hold the material. */
export function isShared(spaces: readonly Space[]): boolean {
	return spaces.some((space) => space.role === 'host');
}

/** Whether the space is where a shared course's material is: the host's, for the student's split. */
export function holdsMaterial(space: Space): boolean {
	return space.role === 'host' && space.own;
}

/**
 * The spaces of a course in the order they are read: the ones to follow first (the host's for a
 * shared course, then the course's own), the other splits after them.
 */
export function orderSpaces<T extends Space>(spaces: readonly T[]): T[] {
	const rank = (space: T) => (space.own ? (space.role === 'host' ? 0 : 1) : 2);
	return spaces
		.map((space, index) => ({ space, index }))
		.sort((a, b) => rank(a.space) - rank(b.space) || a.index - b.index)
		.map(({ space }) => space);
}
