import { DemoCareer, DemoCourses, DemoSharedCourse } from '../../persona.ts';
import { esse3Error, json, route } from '../../router.ts';
import {
	demoActivityKey,
	demoOffered,
	demoOtherCourses,
	demoOtherRows,
	demoOtherUnit,
	demoPartitionKey,
	demoPartitions,
	demoPeriod,
	demoUnit
} from './courses.state.ts';

/**
 * Esse3's public logistics: the partitions of a course's edition, the courses of every programme
 * whose name matches a search, and the teaching units of a logistic unit with the `uGovArId`
 * EasyStaff codes their lessons by.
 */

const API = 'https://s3w.si.unimib.it/e3rest/api/logistica-service-v1/logistica';

const nothing = () => esse3Error(404, 'Nessuna logistica trovata');

/**
 * `adDes` as Esse3 matches it: whole, or as a pattern when it holds `*`, capitals told from small
 * letters either way.
 */
function named(pattern: string): (name: string) => boolean {
	const parts = pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'));
	const expression = new RegExp(`^${parts.join('.*')}$`);
	return (name) => expression.test(name);
}

/** The rows of the career's and the other programmes' courses named like `pattern`, by name. */
function search(pattern: string, year: number) {
	const matches = named(pattern);
	const own = DemoCareer.activities()
		.filter((activity) => matches(activity.name))
		.flatMap((activity) => {
			const period = demoPeriod(activity, year);
			return demoPartitions(activity, year).map((partition) => ({
				chiaveADFisica: demoActivityKey(activity, year),
				chiavePartizione: demoPartitionKey(activity, year, partition),
				dataInizio: period.start,
				dataFine: period.end
			}));
		});
	const others = demoOtherCourses
		.filter((course) => matches(course.name))
		.flatMap((course) => demoOtherRows(course, year));
	return [...own, ...others].sort((a, b) =>
		a.chiaveADFisica.adDes.localeCompare(b.chiaveADFisica.adDes, 'it')
	);
}

/** `CaricoDocenti` of a partition: the lecturer of the course, when the persona names one. */
function lecturers(adCod: string, unitId: number, index: number, key: object) {
	const course = DemoCourses.all.find((item) => item.code === adCod);
	if (course === undefined) return [];
	const [name, ...surname] = course.teacher.split(' ');
	return [
		{
			adLogId: unitId,
			udLogId: unitId * 10 + index,
			chiavePartizione: key,
			tipoCreCod: 'LEZ',
			docenteId: 40_000 + course.moodleCourseId,
			docenteNome: name.toLocaleUpperCase('it-IT'),
			docenteCognome: surname.join(' ').toLocaleUpperCase('it-IT')
		}
	];
}

export const routes = [
	route(
		`GET ${API}`,
		({ url }) => {
			const year = Number(url.searchParams.get('aaOffId'));
			if (!demoOffered(year)) return nothing();
			const pattern = url.searchParams.get('adDes');
			if (pattern !== null) {
				const start = Number(url.searchParams.get('start') ?? 0);
				const limit = Number(url.searchParams.get('limit') ?? 50);
				const found = search(pattern, year).slice(start, start + limit);
				return found.length === 0 ? nothing() : json(found);
			}
			const programme = url.searchParams.get('cdsCod');
			if (programme !== null && url.searchParams.get('adCod') === null) {
				const rows = demoOtherCourses
					.filter((course) => course.programCode === programme)
					.flatMap((course) => demoOtherRows(course, year));
				return rows.length === 0 ? nothing() : json(rows);
			}
			const adCod = url.searchParams.get('adCod');
			const added = demoOtherCourses.find((item) => item.code === adCod);
			if (added) return json(demoOtherRows(added, year));
			const activity = DemoCareer.activities().find((item) => item.code === adCod);
			if (!activity) return nothing();
			const period = demoPeriod(activity, year);
			const rows = demoPartitions(activity, year).map((partition) => ({
				chiaveADFisica: demoActivityKey(activity, year),
				chiavePartizione: demoPartitionKey(activity, year, partition),
				dataInizio: period.start,
				dataFine: period.end,
				linguaDidCod: 'ita',
				linguaDidDes: 'ITALIANO',
				tipoDidCod: 'C',
				tipoDidDes: 'Convenzionale'
			}));
			return rows.length === 0 ? nothing() : json(rows);
		},
		{ empty: nothing }
	),
	route(
		`GET ${API}/:adLogId/udLogConDettagli`,
		(request) => {
			const unitId = Number(request.params.adLogId);
			const added = demoOtherUnit(unitId);
			if (added && demoOffered(added.year)) {
				return json(
					demoOtherRows(added.course, added.year).map((row, index) => ({
						udLogId: unitId * 10 + index,
						uGovArId: 600_000 + (unitId % 100_000) * 10 + index,
						chiavePartizione: row.chiavePartizione,
						CaricoDocenti: [],
						SyllabusUD: [
							{
								adLogId: unitId,
								udLogId: unitId * 10 + index,
								chiavePartizione: row.chiavePartizione,
								chiaveUDContestualizzata: {
									chiaveAdContestualizzata: row.chiaveADFisica,
									udId: added.course.id,
									udCod: `${added.course.code}M`,
									udDes: added.course.name
								},
								desUdPubblFlg: 1,
								masterFlg: 1,
								realMasterFlg: 1,
								uGovArId: 600_000 + (unitId % 100_000) * 10 + index
							}
						]
					}))
				);
			}
			const unit = demoUnit(unitId);
			if (!unit || !demoOffered(unit.year)) return nothing();
			const { activity, year } = unit;
			/* A shared course's unit is its host's: the host is the master, the course rides along. */
			const shared = activity.code === DemoSharedCourse.code;
			return json(
				demoPartitions(activity, year).map((partition, index) => {
					const key = demoPartitionKey(activity, year, partition);
					const syllabus = (activityKey: object, code: string, master: boolean) => ({
						adLogId: unitId,
						udLogId: unitId * 10 + index,
						chiavePartizione: key,
						chiaveUDContestualizzata: {
							chiaveAdContestualizzata: activityKey,
							udId: activity.id,
							udCod: `${code}M`,
							udDes: activity.name
						},
						desUdPubblFlg: 1,
						masterFlg: master ? 1 : 0,
						realMasterFlg: master ? 1 : 0,
						uGovArId: partition.areaId
					});
					const own = demoActivityKey(activity, year);
					return {
						udLogId: unitId * 10 + index,
						uGovArId: partition.areaId,
						chiavePartizione: key,
						CaricoDocenti: lecturers(activity.code, unitId, index, key),
						SyllabusUD: shared
							? [
									syllabus(
										{
											...own,
											cdsCod: DemoSharedCourse.hostProgramme,
											adCod: DemoSharedCourse.host
										},
										DemoSharedCourse.host,
										true
									),
									syllabus(own, activity.code, false)
								]
							: [syllabus(own, activity.code, true)]
					};
				})
			);
		},
		{ empty: nothing }
	)
];
