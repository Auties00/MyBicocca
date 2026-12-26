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
	it('loads the demo’s fixtures, all but those Node cannot load', () => {
		// Exam results and room bookings (the data API's generated client), and Moodle's assignments,
		// files and forums (TypeScript Node cannot strip): their endpoints answer 404 here. A change in
		// the list is seen.
		assert.deepEqual(
			university.missing.map((m) => m.split(':')[0]),
			[
				'esse3/examsCalendar.results.ts',
				'moodle/assign.assignment.ts',
				'moodle/assign.elearning.ts',
				'moodle/draftArea.ts',
				'moodle/files.assignment.ts',
				'moodle/files.course.ts',
				'moodle/forum.ts',
				'planning/availability.ts',
				'planning/reservations.ts'
			]
		);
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
