import { days } from '../../dates.ts';
import { DemoCareer, DemoCourses, DemoStudent } from '../../persona.ts';
import { esse3Error, html, json, route } from '../../router.ts';
import { demoOtherCourses } from './courses.state.ts';

/**
 * What anyone can read of the programmes, for the calendar's folders: the public offer
 * (offerta-service, no account) and the public list of upcoming exams (`PaginaListaAppelli.do`),
 * an HTML page laid out as the real one, so the app's parser reads it as it reads Esse3's.
 */

const OFFER = 'https://s3w.si.unimib.it/e3rest/api/offerta-service-v1/offerte';
const GUIDE = 'https://s3w.si.unimib.it/Guide/PaginaListaAppelli.do';

interface DemoProgramme {
	id: number;
	code: string;
	name: string;
	courseType: string;
	department: string;
}

const DEPARTMENTS: Readonly<Record<string, { id: number; name: string }>> = {
	'2952': { id: 10033, name: 'DIPARTIMENTO DI INFORMATICA, SISTEMISTICA E COMUNICAZIONE' },
	'2951': { id: 10034, name: 'DIPARTIMENTO DI FISICA "GIUSEPPE OCCHIALINI"' },
	'2953': { id: 10032, name: 'DIPARTIMENTO DI MATEMATICA E APPLICAZIONI' },
	'2958': { id: 10027, name: 'DIPARTIMENTO DI STATISTICA E METODI QUANTITATIVI' },
	'2960': { id: 10024, name: 'DIPARTIMENTO DI PSICOLOGIA' },
	'001145': { id: 10039, name: 'DIPARTIMENTO DI GIURISPRUDENZA (SCHOOL OF LAW)' }
};

const PROGRAMMES: readonly DemoProgramme[] = [
	{
		id: DemoCareer.courseOfStudyId,
		code: 'E3101Q',
		name: 'INFORMATICA',
		courseType: 'L2',
		department: '2952'
	},
	{ id: 10567, code: 'F9101Q', name: 'DATA SCIENCE', courseType: 'LM', department: '2952' },
	{
		id: DemoStudent.pastCareer.programId,
		code: 'E3005Q',
		name: 'FISICA',
		courseType: 'L2',
		department: '2951'
	},
	{ id: 10411, code: 'E3501Q', name: 'MATEMATICA', courseType: 'L2', department: '2953' },
	{
		id: 10760,
		code: 'E4104B',
		name: 'STATISTICA E GESTIONE DELLE INFORMAZIONI',
		courseType: 'L2',
		department: '2958'
	},
	{
		id: 10761,
		code: 'E4103B',
		name: 'SCIENZE STATISTICHE ED ECONOMICHE',
		courseType: 'L2',
		department: '2958'
	},
	{
		id: 10220,
		code: 'E2401P',
		name: 'SCIENZE E TECNICHE PSICOLOGICHE',
		courseType: 'L2',
		department: '2960'
	},
	{
		id: 10301,
		code: 'E1401A',
		name: 'SCIENZE DEI SERVIZI GIURIDICI',
		courseType: 'L2',
		department: '001145'
	}
];

const offerRow = (programme: DemoProgramme, year: number) => ({
	aaOffId: year,
	cdsOffId: programme.id,
	cdsCod: programme.code,
	cdsDes: programme.name,
	dipCod: programme.department,
	dipDes: DEPARTMENTS[programme.department].name,
	tipoCorsoCod: programme.courseType,
	tipiCorsoCod: programme.courseType,
	tipoCorsoDes: programme.courseType === 'LM' ? 'Corso di Laurea Magistrale' : 'Corso di Laurea',
	statoAttCod: { value: 'A' },
	offertaExistsFlg: 1,
	logisticaExistsFlg: 1
});

/** The activities a programme offers in `year`, as the offer's `attivita` lists them. */
function activities(programme: DemoProgramme, year: number) {
	const own =
		programme.code === 'E3101Q'
			? DemoCareer.activities().map((activity) => ({
					id: activity.id,
					code: activity.code,
					name: activity.name
				}))
			: demoOtherCourses
					.filter((course) => course.programCode === programme.code)
					.map((course) => ({ id: course.id, code: course.code, name: course.name }));
	return own.map((activity) => ({
		chiaveAdContestualizzata: {
			aaOffId: year,
			cdsId: programme.id,
			cdsCod: programme.code,
			cdsDes: programme.name,
			aaOrdId: year,
			aaOrdCod: `${programme.code}-11`,
			aaOrdDes: programme.name,
			pdsId: 9999,
			pdsCod: 'GGG',
			pdsDes: 'PERCORSO COMUNE',
			adId: activity.id,
			adCod: activity.code,
			adDes: activity.name,
			afId: null
		},
		tipoEsaCod: 'S',
		tipoEsaDes: 'Scritto',
		nonErogabileOdFlg: 0
	}));
}

const pad = (value: number) => String(value).padStart(2, '0');
const day = (date: Date) =>
	`${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
const escape = (text: string) =>
	text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

function select(id: string, options: { value: number; title: string }[]): string {
	return `<select id="${id}" name="${id}" class="form-control "><option value="X" title="">Tutti</option>${options
		.map(
			(option) =>
				`<option value="${option.value}" title="${escape(option.title)}">${escape(option.title)}</option>`
		)
		.join('')}</select>`;
}

interface Sitting {
	code: string;
	name: string;
	adId: number;
	teacher: string;
	/** Days from today. */
	inDays: number;
	time: string;
	type: string;
}

/** Two sittings of each course a programme examines in the coming weeks. */
function sittings(programme: DemoProgramme): Sitting[] {
	const courses =
		programme.code === 'E3101Q'
			? DemoCourses.current.map((course) => ({
					code: course.code,
					name: course.name,
					adId: DemoCareer.activityId(course),
					teacher: course.teacher
				}))
			: demoOtherCourses
					.filter((course) => course.programCode === programme.code)
					.map((course) => ({
						code: course.code,
						name: course.name,
						adId: course.id,
						teacher: 'ROSSI ANNA'
					}));
	return courses.flatMap((course, index) => [
		{ ...course, inDays: 9 + index * 3, time: '09:00', type: 'Scritto' },
		{ ...course, inDays: 38 + index * 3, time: '14:00', type: 'Scritto e orale' }
	]);
}

function listing(programme: DemoProgramme): string {
	const department = DEPARTMENTS[programme.department];
	const programmes = PROGRAMMES.filter((item) => item.department === programme.department);
	const rows = sittings(programme)
		.map((sitting, index) => {
			const date = days(sitting.inDays);
			const from = days(sitting.inDays - 30);
			const to = days(sitting.inDays - 3);
			const link = `Guide/PaginaDettaglioTurnoOfferta.do?ad_id=${sitting.adId}&amp;cds_id=${programme.id}&amp;app_id=${index + 1}&amp;app_log_id=1&amp;FAC_ID_SEL=${department.id}`;
			return `<tr>
<td rowspan="1" title="" class="">[${sitting.code}] ${escape(sitting.name)}</td><td rowspan="1" title="" class="">${day(from)} - ${day(to)}</td><td title="" class=""><a href="${link}">${day(date)} - ${sitting.time}</a></td><td title="" class="">${sitting.type}</td><td title="" class="">
<value>${escape(sitting.teacher.toLocaleUpperCase('it-IT'))}</value>
<br>
</td><td title="" class="">${index % 4}</td>
</tr>`;
		})
		.join('\n');
	return `<!DOCTYPE html><html lang="it"><body>
<form>${select(
		'FAC_ID',
		Object.entries(DEPARTMENTS).map(([code, item]) => ({
			value: item.id,
			title: `[${code}] ${item.name}`
		}))
	)}${select(
		'CDS_ID',
		programmes.map((item) => ({ value: item.id, title: `[${item.code}] ${item.name}` }))
	)}</form>
<table id="tableAppelli" class="table table-1">
<tr>
<th id="tableAppellith1" class="">Attivit&agrave; Didattica</th><th id="tableAppellith2" class="">Periodo Iscrizioni (Dal - Al)</th><th id="tableAppellith3" class="">Data e Ora dei turni</th><th id="tableAppellith4" class="">Tipo</th><th id="tableAppellith5" class="">Docenti</th><th id="tableAppellith6" class=""># Iscr.</th>
</tr>
${rows}
</table></body></html>`;
}

function departments(): string {
	return `<!DOCTYPE html><html lang="it"><body><form>${select(
		'FAC_ID',
		Object.entries(DEPARTMENTS).map(([code, item]) => ({
			value: item.id,
			title: `[${code}] ${item.name}`
		}))
	)}</form></body></html>`;
}

export const routes = [
	route(
		`GET ${OFFER}`,
		({ url }) => {
			const year = Number(url.searchParams.get('aaOffId'));
			const code = url.searchParams.get('cdsCod');
			const start = Number(url.searchParams.get('start') ?? 0);
			const limit = Number(url.searchParams.get('limit') ?? 50);
			const rows = PROGRAMMES.filter((programme) => code === null || programme.code === code)
				.map((programme) => offerRow(programme, year))
				.slice(start, start + limit);
			return rows.length === 0 ? esse3Error(404, 'Nessuna offerta trovata') : json(rows);
		},
		{ empty: () => esse3Error(404, 'Nessuna offerta trovata') }
	),
	route(
		`GET ${OFFER}/:year/:cdsId/attivita`,
		(request) => {
			const programme = PROGRAMMES.find((item) => item.id === Number(request.params.cdsId));
			const start = Number(request.url.searchParams.get('start') ?? 0);
			const limit = Number(request.url.searchParams.get('limit') ?? 50);
			const rows = programme
				? activities(programme, Number(request.params.year)).slice(start, start + limit)
				: [];
			return rows.length === 0 ? esse3Error(404, 'Nessuna attività trovata') : json(rows);
		},
		{ empty: () => esse3Error(404, 'Nessuna attività trovata') }
	),
	route(`GET ${GUIDE}`, ({ url }) => {
		const programme = PROGRAMMES.find((item) => item.id === Number(url.searchParams.get('CDS_ID')));
		return html(programme ? listing(programme) : departments());
	})
];
