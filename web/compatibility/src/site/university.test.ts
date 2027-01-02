// The stand-in's machine is elsewhere, as GitHub's are: its dates must be Rome's all the same.
process.env.TZ = 'UTC';
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import type { Fixture } from '../page/options.ts';
import { MOODLE_BROWSER, WS_TOKEN } from './moodle.ts';
import { PASSWORD, USERNAME } from '../config/scenarios.ts';
import { University } from './university.ts';

const API = '/relay/s3w.si.unimib.it/e3rest/api/';
const BASIC = 'Basic ' + Buffer.from(`${USERNAME}:${PASSWORD}`).toString('base64');
let university: University;

before(async () => {
	university = await University.load();
});

async function ask(
	path: string,
	{ authorization = BASIC as string | null, fixture = 'normal' as Fixture, method = 'GET' } = {}
) {
	const [pathname, search = ''] = path.split('?');
	const headers = new Headers(authorization ? { authorization } : {});
	const answer = await university.answer(
		{ method, path: pathname, search: search && '?' + search, headers, body: '' },
		fixture
	);
	assert.ok(answer, path);
	const text = await answer.text();
	return {
		status: answer.status,
		relayed: answer.headers.get('x-relay-status'),
		body: (text ? JSON.parse(text) : undefined) as any
	};
}

describe('the university stand-in', () => {
	// Exam results and room bookings (the data API's generated client), Moodle's assignments, files and
	// forums (TypeScript Node cannot strip) answered 404 until the modules were bundled.
	it('answers the rooms, the assignments and the forums too, and forgets a post with the scenario', async () => {
		const moodle = async (wsfunction: string, body: Record<string, string>) => {
			const answer = await university.answer(
				{
					method: 'POST',
					path: '/relay/elearning.unimib.it/webservice/rest/server.php',
					search: `?moodlewsrestformat=json&wsfunction=${wsfunction}`,
					headers: new Headers({ 'content-type': 'application/x-www-form-urlencoded' }),
					body: new URLSearchParams({ wstoken: WS_TOKEN, ...body }).toString()
				},
				'normal'
			);
			assert.equal(answer?.status, 200, wsfunction);
			return (await answer.json()) as any;
		};
		const { courses } = await moodle('mod_assign_get_assignments', {});
		assert.ok(courses.flatMap((course: any) => course.assignments).length, 'assignments');
		// Students cannot write in a course's announcements.
		const forum = (await moodle('mod_forum_get_forums_by_courses', {})).find((one: any) => one.type === 'general');
		const discussions = async () => (await moodle('mod_forum_get_forum_discussions', { forumid: String(forum.id) })).discussions.length;
		const before = await discussions();
		await moodle('mod_forum_add_discussion', { forumid: String(forum.id), subject: 'Prova', message: 'Prova' });
		assert.equal(await discussions(), before + 1);
		university.reset();
		assert.equal(await discussions(), before);
	});

	it('has its dates in Rome: a deadline at the end of the day, and a booked time taken', async () => {
		const send = async (method: string, target: string, body = '') => {
			const [path, search = ''] = target.split('?');
			const answer = await university.answer({ method, path: '/relay/' + path, search: search && '?' + search, headers: new Headers(), body }, 'normal');
			assert.equal(answer?.status, 200, target);
			return (await answer.json()) as any;
		};
		const inRome = (seconds: number) => new Date(seconds * 1000).toLocaleString('sv-SE', { timeZone: 'Europe/Rome' });
		const moodle = 'elearning.unimib.it/webservice/rest/server.php?wsfunction=';
		const { courses } = await send('POST', moodle + 'mod_assign_get_assignments', `wstoken=${WS_TOKEN}`);
		const due = courses.flatMap((course: any) => course.assignments).map((one: any) => inRome(one.duedate).slice(11, 16));
		assert.deepEqual([...new Set(due)], ['23:59']);

		// The first free time of the first day the desk is open, booked as the app books it: at its instant in Rome.
		const entry = 'gestioneorari.didattica.unimib.it/portaleplanningAPI/api/entry';
		const today = Date.now();
		const days = Array.from({ length: 14 }, (_, i) => inRome(today / 1000 + (i + 1) * 86_400).slice(0, 10));
		const slots = async (day: string) => (await send('GET', `${entry}/62/schedule/${day}/11/10`)).schedule[day] as Record<string, { disponibili: number }>;
		let day = '';
		let time: string | undefined;
		for (day of days) if ((time = Object.entries(await slots(day)).find(([, slot]) => slot.disponibili)?.[0])) break;
		assert.ok(time, 'a free time in the next two weeks');
		const start = [Date.parse(`${day}T${time.slice(0, 5)}:00+01:00`), Date.parse(`${day}T${time.slice(0, 5)}:00+02:00`)]
			.map((at) => at / 1000)
			.find((at) => inRome(at).startsWith(`${day} ${time.slice(0, 5)}`));
		const booking = { start_time: start, end_time: start! + 600, durata: 600, entry_type: 62, area: 11, public_primary: USERNAME, utente: {} };
		await send('POST', `${entry}/store`, JSON.stringify(booking));
		assert.equal((await slots(day))[time].disponibili, 0, `${day} at ${time} is taken`);
		university.reset();
		assert.equal((await slots(day))[time].disponibili, 1, 'and free again for the next scenario');
	});

	it('gives and takes Moodle’s files for the token its sign-in hands over', async () => {
		const files = async (path: string, token: string, form?: FormData) => {
			const sent = form && new Response(form);
			const answer = await university.answer(
				{
					method: sent ? 'POST' : 'GET',
					path: `/relay/elearning.unimib.it/webservice/${path}`,
					search: `?token=${token}`,
					headers: sent?.headers ?? new Headers(),
					body: sent ? await sent.arrayBuffer() : ''
				},
				'normal'
			);
			return answer!;
		};
		const slides = 'pluginfile.php/1410110/mod_resource/content/1/slide_1.pdf';
		const given = await files(slides, WS_TOKEN);
		assert.equal(given.status, 200);
		assert.match(await given.text(), /^%PDF/);
		// The second is the demo build's own (the app's lib/demo/tokens.ts), which no sign-in here hands over.
		for (const token of ['other', 'd3e40000d3e40000d3e40000d3e40000']) assert.equal((await files(slides, token)).status, 403);
		const form = new FormData();
		form.append('itemid', '0');
		form.append('file', new File([new Uint8Array([0xff, 0xfe, 0x00, 0x80])], 'foto.jpg', { type: 'image/jpeg' }));
		const [taken] = (await (await files('upload.php', WS_TOKEN, form)).json()) as any[];
		assert.deepEqual([taken.filename, taken.filesize], ['foto.jpg', 4]);
	});

	it('answers only under /relay/', async () => {
		assert.equal(
			await university.answer(
				{ method: 'GET', path: '/login', search: '', headers: new Headers(), body: '' },
				'normal'
			),
			undefined
		);
	});

	it('signs in with the password and with the token it issued, as the demo student', async () => {
		const { body } = await ask(API + 'login/jwt/new');
		assert.match(body.jwt, /\.ci$/);
		const signed = await ask(API + 'login', { authorization: 'Bearer ' + body.jwt });
		assert.equal(signed.status, 200);
		assert.equal(signed.relayed, '200');
		assert.equal(signed.body.user.firstName, 'MARCO');
		assert.equal(signed.body.user.trattiCarriera[0].matId, 710001);
		assert.equal((await ask(API + 'logout')).status, 200);
	});

	it('refuses other credentials, as Esse3 does', async () => {
		for (const authorization of [null, 'Basic ' + btoa(USERNAME + ':wrong'), 'Bearer a.b.signed']) {
			const refused = await ask(API + 'login', { authorization });
			assert.equal(refused.status, 401);
			assert.equal(refused.relayed, '401');
			assert.deepEqual(refused.body, { retCode: -1, retErrMsg: 'Credenziali non valide' });
		}
	});

	it('answers what the production build asks after signing in with the demo’s data', async () => {
		const careers = await ask(API + 'carriere-service-v1/carriere');
		assert.equal(careers.status, 200);
		assert.equal(careers.body[0].stuId, 700001);
		for (const path of [
			'libretto-service-v2/libretti?optionalFields=tipoCorsoCod',
			'libretto-service-v2/libretti/710001/prenotazioni?attoreCod=STU&order=-dataOraTurno',
			'libretto-service-v2/libretti/710001/righe/',
			'libretto-service-v2/libretti/710001/stats',
			'libretto-service-v2/libretti/710001/medie',
			'piani-service-v1/piani/700001'
		]) {
			const answer = await ask(API + path);
			assert.equal(answer.status, 200, path);
			assert.equal(answer.relayed, '200', path);
		}
		const timetable = await university.answer(
			{
				method: 'GET',
				path: '/relay/gestioneorari.didattica.unimib.it/PortaleStudentiUnimib/combo.php',
				search: '?sw=ec_&page=corsi&aa=2026',
				headers: new Headers(),
				body: ''
			},
			'normal'
		);
		assert.equal(timetable?.status, 200);
		assert.match(await timetable!.text(), /INFORMATICA/);
	});

	it('leaves the services that need SSO down, and answers unknown Esse3 lists as empty', async () => {
		const moodle = await ask('/relay/elearning.unimib.it/lib/ajax/service.php', { method: 'POST' });
		assert.equal(moodle.status, 503);
		assert.equal(moodle.relayed, '503');
		const unknown = await ask(API + 'nothing-service-v1/nothing');
		assert.deepEqual(unknown, {
			status: 404,
			relayed: '404',
			body: { retCode: -1, retErrMsg: 'Nessun dato trovato' }
		});
	});

	it("answers Moodle's web service with the token its sign-in hands over, and refuses any other", async () => {
		const site = async (wstoken: string) => {
			const answer = await university.answer(
				{
					method: 'POST',
					path: '/relay/elearning.unimib.it/webservice/rest/server.php',
					search: '?moodlewsrestformat=json&wsfunction=core_webservice_get_site_info',
					headers: new Headers({ 'content-type': 'application/x-www-form-urlencoded' }),
					body: new URLSearchParams({ wstoken }).toString()
				},
				'normal'
			);
			assert.ok(answer);
			return { status: answer.status, body: (await answer.json()) as any };
		};
		const signed = await site(WS_TOKEN);
		assert.equal(signed.status, 200);
		assert.equal(signed.body.username, USERNAME);
		const refused = await site('0123456789abcdef0123456789abcdef');
		assert.equal(refused.status, 200);
		assert.equal(refused.body.errorcode, 'invalidtoken');
	});

	it("answers the relay's own endpoints of Moodle's sign-in browser", async () => {
		const answer = async (method: string, path: string) =>
			university.answer({ method, path, search: '', headers: new Headers(), body: '' }, 'normal');
		const config = await answer('GET', MOODLE_BROWSER.config);
		assert.deepEqual(await config?.json(), { turnstileSiteKey: null });
		assert.equal((await answer('POST', MOODLE_BROWSER.prewarm))?.status, 204);
		const created = (await (await answer('POST', MOODLE_BROWSER.session))?.json()) as any;
		assert.equal(created.queuePosition, 0);
		assert.ok(created.wsPath.startsWith(MOODLE_BROWSER.ws + '?ticket='));
	});

	it('answers as each fixture, as the demo build does', async () => {
		// The empty account is a student with a career and no data: its careers answer, its lists do not.
		const empty = await ask(API + 'login', { fixture: 'empty' });
		assert.equal(empty.body.user.trattiCarriera.length, 1);
		const careers = await ask(API + 'carriere-service-v1/carriere', { fixture: 'empty' });
		assert.equal(careers.status, 200);
		assert.ok(careers.body.length >= 1);
		const matId = careers.body[0].matId;
		const none = await ask(API + `libretto-service-v2/libretti/${matId}/righe/`, {
			fixture: 'empty'
		});
		assert.equal(none.status, 404);

		const huge = await ask(API + 'carriere-service-v1/carriere', { fixture: 'huge' });
		assert.ok(huge.body.length >= 12);
		const ids = huge.body.map((c: { stuId: number }) => c.stuId);
		assert.equal(new Set(ids).size, ids.length, 'distinct ids');
		const copy = huge.body.at(-1).matId;
		const ofCopy = await ask(API + `libretto-service-v2/libretti/${copy}/righe/`, {
			fixture: 'huge'
		});
		assert.equal(ofCopy.status, 200, 'a copy’s own requests are answered as its original’s');

		const normal = await ask(API + 'carriere-service-v1/carriere');
		const long = await ask(API + 'carriere-service-v1/carriere', { fixture: 'long-names' });
		assert.ok(JSON.stringify(long.body).length > JSON.stringify(normal.body).length + 80);
	});
});
