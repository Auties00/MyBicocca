import { DemoCourses, type DemoCourse } from '../../persona.ts';

/**
 * The e-learning spaces Moodle has for the persona's courses besides the ones the student
 * follows: the two streams of programming languages, a module of databases to subscribe to, a
 * lab space with enrolment closed, and one that asks an enrolment key. Shared by the search, the
 * enrolment methods and the self-enrolment fixtures; no routes here.
 */
export interface DemoSpace {
	id: number;
	shortName: string;
	fullName: string;
	/** Whether the space has a self-enrolment method switched on. */
	selfEnrolment: boolean;
}

const idNumber = (course: DemoCourse) => `${course.academicYear}-${course.year}-${course.code}`;

const SMALL_WORDS = new Set(['e', 'di', 'del', 'della']);

const titled = (name: string) =>
	name
		.toLowerCase()
		.split(' ')
		.map((word) => (SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
		.join(' ');

const space = (
	id: number,
	course: DemoCourse,
	suffix: string,
	label: string,
	selfEnrolment = true
): DemoSpace => ({
	id,
	shortName: `${idNumber(course)}-${suffix}`,
	fullName: `${titled(course.name)} - ${label}`,
	selfEnrolment
});

/** The spaces the student isn't enrolled in at first. 5810 is a multiple of 7: it asks a key. */
export function demoSpaces(): DemoSpace[] {
	const { languages, databases, operatingSystems, algorithms } = DemoCourses;
	return [
		space(5805, languages, 'T1', 'Turno 1'),
		space(5806, languages, 'T2', 'Turno 2'),
		space(5807, databases, `${databases.code}M`, 'Laboratorio SQL'),
		space(5808, operatingSystems, 'LAB', 'Laboratorio', false),
		space(5810, algorithms, 'TA', 'Tutorato')
	];
}

/** The spaces the student follows from the start: the base space of each course. */
export function demoBaseSpaces(): DemoSpace[] {
	return DemoCourses.all.map((course) => ({
		id: course.moodleCourseId,
		shortName: idNumber(course),
		fullName: titled(course.name),
		selfEnrolment: true
	}));
}
