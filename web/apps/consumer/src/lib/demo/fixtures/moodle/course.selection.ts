import { DemoElearning } from '../../persona.ts';
import { json, route } from '../../router.ts';
import { demoBaseSpaces, demoSpaces, type DemoSpace } from './spaces.ts';

/**
 * Moodle's course search (`core_course_search_courses`) and the enrolment methods of a course
 * (`core_enrol_get_course_enrolment_methods`), as the course selection reads them. Like Moodle,
 * the search answers every space whose names hold the text: matching the shortname is the app's.
 */

const SERVER = 'https://elearning.unimib.it/webservice/rest/server.php';

const all = () => [...demoBaseSpaces(), ...demoSpaces()];

const found = (space: DemoSpace) => ({
	id: space.id,
	fullname: space.fullName,
	displayname: space.fullName,
	shortname: space.shortName,
	courseimage: '',
	categoryid: DemoElearning.categoryId,
	categoryname: 'Informatica',
	sortorder: space.id,
	summary: '',
	summaryformat: 1,
	summaryfiles: [],
	overviewfiles: [],
	showactivitydates: true,
	showcompletionconditions: true,
	contacts: [],
	enrollmentmethods: space.selfEnrolment ? ['self'] : ['manual']
});

export const routes = [
	route(
		`POST ${SERVER}?wsfunction=core_course_search_courses`,
		async (request) => {
			const text = ((await request.form()).get('criteriavalue') ?? '').trim().toLowerCase();
			const courses = all().filter(
				(space) =>
					text !== '' &&
					(space.shortName.toLowerCase().includes(text) ||
						space.fullName.toLowerCase().includes(text))
			);
			return json({ total: courses.length, courses: courses.map(found), warnings: [] });
		},
		{ empty: () => json({ total: 0, courses: [], warnings: [] }) }
	),
	route(`POST ${SERVER}?wsfunction=core_enrol_get_course_enrolment_methods`, async (request) => {
		const id = Number((await request.form()).get('courseid'));
		const space = all().find((candidate) => candidate.id === id);
		return json([
			{ id: id * 10 + 1, courseid: id, type: 'manual', name: 'Iscrizioni manuali', status: true },
			...(space?.selfEnrolment
				? [
						{
							id: id * 10,
							courseid: id,
							type: 'self',
							name: 'Iscrizione spontanea',
							status: true,
							wsfunction: 'enrol_self_get_instance_info'
						}
					]
				: [])
		]);
	})
];
