import { Response } from 'miniflare';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { DEMO_CODE, Elsewhere, demoUsage, type Crash } from '../dev/elsewhere.ts';
import type { Entry } from '../dev/telemetry.ts';
import {
	diagnosticId,
	type Announced,
	type AppCrashes,
	type Deed,
	type ServiceReport,
	type Trail,
	type Usage,
	type WebError
} from '../src/protocol.ts';
import { EDITOR, Server, VIEWER } from './server.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOW = Date.now();

const entry = (ago: number, id: string, name: string, more: Partial<Entry> = {}): Entry => ({
	atMs: NOW - ago,
	id,
	type: 'journey',
	name,
	platform: 'android',
	app: '1.1.0',
	outcome: 'ok',
	...more
});
const request = (ago: number, id: string, service: string, more: Partial<Entry> = {}) =>
	entry(ago, id, 'request', { service, value: 100, ...more });

const ENTRIES: Entry[] = [
	request(HOUR, 'AAAAAAAAAA', 'esse3'),
	request(HOUR, 'AAAAAAAAAA', 'esse3', { value: 300, weight: 3 }),
	request(HOUR, 'BBBBBBBBBB', 'esse3', { outcome: 'unavailable', value: 9000 }),
	// Nobody's fault, or the student's own.
	request(HOUR, 'BBBBBBBBBB', 'esse3', { outcome: 'offline' }),
	request(HOUR, 'BBBBBBBBBB', 'esse3', { outcome: 'cancelled' }),
	request(HOUR, 'BBBBBBBBBB', 'esse3', { outcome: 'relay' }),
	request(HOUR, 'BBBBBBBBBB', 'esse3', { outcome: 'auth' }),
	request(5 * DAY, 'AAAAAAAAAA', 'moodle', { outcome: 'timeout' }),
	entry(HOUR, 'CCCCCCCCCC', 'data_load', {
		platform: 'web',
		app: '1.6.1',
		feature: 'elearning.courses.getCourses',
		source: 'network'
	}),
	entry(HOUR, 'CCCCCCCCCC', 'data_load', {
		platform: 'web',
		app: '1.6.1',
		feature: 'esse3.exams.getExams',
		source: 'cache'
	}),
	entry(2 * DAY, 'AAAAAAAAAA', 'exam_book', { value: 500 }),
	entry(2 * DAY, 'BBBBBBBBBB', 'exam_book', { value: 700 }),
	entry(2 * DAY, 'BBBBBBBBBB', 'exam_book', { value: 9000, outcome: 'timeout' }),
	entry(2 * DAY, 'BBBBBBBBBB', 'exam_book', { value: 20, outcome: 'cancelled' }),
	entry(10 * DAY, 'AAAAAAAAAA', 'exam_book', { value: 400 }),
	entry(3 * HOUR, 'AAAAAAAAAA', 'screen_view', { type: 'event', outcome: '', screen: 'exams' }),
	entry(3 * HOUR, 'CCCCCCCCCC', 'uncaught_error', {
		type: 'event',
		platform: 'web',
		app: '1.6.1',
		outcome: '',
		error_name: 'TypeError',
		stack: '/a.js:1:2',
		screen: 'exams'
	})
];

const CRASHES: Crash[] = [
	{
		id: 'c1',
		title: 'Exams.kt line 3',
		subtitle: 'IllegalStateException',
		type: 'FATAL',
		events: 5,
		installs: 2,
		signals: ['SIGNAL_FRESH', 'SIGNAL_UNKNOWN'],
		codes: ['AAAAA-AAAAA']
	},
	{ id: 'c2', title: 'Net.kt', subtitle: 'decode', type: 'NON_FATAL', events: 50, installs: 9 }
];

let others: Elsewhere;
let server: Server;

const fresh = async (bindings?: Record<string, string>) => {
	others = new Elsewhere(ENTRIES, CRASHES);
	return Server.start(bindings ?? others.bindings, undefined, others);
};
const get = async <T>(path: string, who = EDITOR): Promise<T> => {
	const response = await server.as(who, 'GET', `/lab/api/${path}`);
	expect(response.status).toBe(200);
	return (await response.json()) as T;
};
const refusal = async (path: string, method = 'GET', body?: unknown) => {
	const response = await server.as(EDITOR, method, `/lab/api/${path}`, body);
	return [response.status, ((await response.json()) as { error: string }).error];
};

describe('what the apps sent', () => {
	beforeAll(async () => {
		server = await fresh();
	});
	afterAll(() => server.stop());

	test('a service is judged by the requests that reached for it', async () => {
		const reports = await get<ServiceReport[]>('insights/services');
		expect(reports.map((r) => r.service)).toEqual(['esse3', 'moodle']);
		const [esse3, moodle] = reports;
		expect(esse3.hours).toEqual([
			{ at: expect.any(Number), all: 6, failed: 1, installs: 2, hit: 1 }
		]);
		expect((esse3.hours[0].at as number) % HOUR).toBe(0);
		expect(esse3).toMatchObject({
			medianMs: 300,
			faults: [{ outcome: 'unavailable', count: 1 }]
		});
		// What the web loads counts too, unless it came from its own cache.
		expect(moodle.hours).toMatchObject([{ all: 1, failed: 0 }]);
		expect(moodle.days).toMatchObject([
			{ all: 1, failed: 1 },
			{ at: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), all: 1, failed: 0 }
		]);
	});

	test('usage counts installs once and compares with the week before', async () => {
		const all = await get<Usage>('insights/usage');
		expect(all.installs).toEqual({ day: 3, week: 3, month: 3 });
		expect(all.versions).toEqual([
			{ platform: 'android', app: '1.1.0', installs: 2 },
			{ platform: 'web', app: '1.6.1', installs: 1 }
		]);
		expect(all.days.at(-1)).toMatchObject({ ios: 0 });
		expect(all.journeys).toEqual([
			{
				name: 'exam_book',
				times: 4,
				ok: 2,
				cancelled: 1,
				medianMs: 500,
				slowMs: 700,
				fault: 'timeout',
				before: { times: 1, ok: 1, cancelled: 0, medianMs: 400, slowMs: 400 }
			}
		]);
		expect(all.screens).toEqual([{ screen: 'exams', opened: 1, installs: 1 }]);
		const web = await get<Usage>('insights/usage?platform=web');
		expect(web).toMatchObject({ installs: { week: 1 }, journeys: [], screens: [] });
		expect(web.days.some((d) => d.android > 0)).toBe(true);
		expect(await refusal("insights/usage?platform=web'--")).toEqual([400, 'no such platform']);
	});

	test('errors of the web app are told apart by where they happened', async () => {
		const [error] = await get<WebError[]>('insights/web-errors');
		expect(error).toEqual({
			name: 'TypeError',
			stack: '/a.js:1:2',
			times: 1,
			installs: 1,
			lastSeenAtMs: Math.floor((NOW - 3 * HOUR) / 1000) * 1000
		});
	});

	test('crashes come from Firebase with what it says about them', async () => {
		const [android] = await get<AppCrashes[]>('insights/crashes');
		expect(android).toMatchObject({
			platform: 'android',
			crashFree: { installs: 99.21, sessions: 99.84 },
			issues: [
				{ id: 'c1', type: 'crash', events: 5, installs: 2, signals: ['new'] },
				{ id: 'c2', type: 'error', events: 50 }
			]
		});
		expect(android.issues[0].url).toMatch(/^https:\/\/console\.firebase\.google\.com\//);
	});

	test('answers are kept for a while', async () => {
		await get('insights/services');
		const before = others.asked.length;
		await get('insights/services');
		expect(others.asked.length).toBe(before);
	});

	test('a support code finds one install, however it is typed', async () => {
		const response = await server.as(EDITOR, 'POST', '/lab/api/support', { code: ' aaaaa aaaaa' });
		const trail = (await response.json()) as Trail;
		expect(trail.code).toBe('AAAAA-AAAAA');
		expect(trail.steps).toMatchObject({ found: { more: false } });
		const { list } = (trail.steps as { found: { list: { atMs: number }[] } }).found;
		expect(list).toHaveLength(6);
		expect(list.map((s) => s.atMs)).toEqual(list.map((s) => s.atMs).toSorted((a, b) => b - a));
		expect(list.at(-1)).toEqual({
			atMs: Math.floor((NOW - 10 * DAY) / 1000) * 1000,
			type: 'journey',
			name: 'exam_book',
			platform: 'android',
			app: '1.1.0',
			value: 400,
			about: { outcome: 'ok' }
		});
		expect(trail.crashes).toMatchObject({
			found: [
				{ title: 'Exams.kt line 3', type: 'crash', device: 'Pixel 9', system: 'Android (16)' }
			]
		});
		for (const code of ["AAAAA'--AA", 'AAAAA', 'UUUUUUUUUU', 7])
			expect((await refusal('support', 'POST', { code }))[0]).toBe(400);
		// It is told that someone looked, but not at whom.
		const deeds = await get<Deed[]>('deeds');
		expect(deeds[0]).toMatchObject({ by: EDITOR, what: 'looked-up', to: '', detail: '' });
	});
});

describe('the announcement', () => {
	beforeEach(async () => {
		server = await fresh();
		return () => server.stop();
	});

	const put = (body: Record<string, unknown>) =>
		server.as(EDITOR, 'PUT', '/lab/api/announcements', {
			title: 'Hello',
			html: '<p>All <b>fine</b></p>',
			to: 'everyone',
			shown: true,
			again: false,
			...body
		});
	const stored = () =>
		JSON.parse(
			(others.settings.parameters as Record<string, { defaultValue: { value: string } }>)
				.admin_announcement.defaultValue.value
		) as Record<string, unknown>;

	test('only the announcement changes, and it keeps its id unless all should see it again', async () => {
		const first = await get<Announced>('announcements');
		expect(first).toEqual({
			everyone: {
				to: 'everyone',
				condition: null,
				announcement: null,
				picked: false,
				behind: null
			},
			others: [],
			version: 'etag-41'
		});
		const made = (await (await put({ version: first.version })).json()) as Announced;
		const html = '<p>All <strong>fine</strong></p>';
		expect(made.everyone.announcement).toMatchObject({ title: 'Hello', html, shown: true });
		// The released app reads the first four, so they stay as they always were.
		expect(stored()).toEqual({
			show: true,
			id: made.everyone.announcement!.id,
			title: 'Hello',
			message: 'All fine',
			html
		});
		expect(others.settings).toMatchObject({
			conditions: [{ name: 'half' }],
			parameters: { min_version: { defaultValue: { value: '3' } } }
		});
		expect(others.settings).not.toHaveProperty('version');

		const corrected = (await (
			await put({ version: made.version, title: 'Hello!' })
		).json()) as Announced;
		expect(corrected.everyone.announcement).toEqual({
			...made.everyone.announcement,
			title: 'Hello!'
		});
		const again = (await (
			await put({ version: corrected.version, again: true })
		).json()) as Announced;
		expect(again.everyone.announcement!.id).not.toBe(made.everyone.announcement!.id);
		const ended = (await (await put({ version: again.version, shown: false })).json()) as Announced;
		expect(ended.everyone.announcement).toMatchObject({
			id: again.everyone.announcement!.id,
			shown: false
		});
		expect(stored().show).toBe(false);
		expect((await get<Deed[]>('deeds')).map((d) => [d.what, d.to])).toEqual([
			['ended-announcement', 'Hello'],
			['announced', 'Hello'],
			['changed-announcement', 'Hello!'],
			['announced', 'Hello']
		]);
	});

	test("someone else's change isn't undone", async () => {
		const { version } = await get<Announced>('announcements');
		others.changes++;
		const late = await put({ version });
		expect(late.status).toBe(409);
		expect(others.settings.parameters).not.toHaveProperty('admin_announcement');
		expect(await get('deeds')).toEqual([]);
	});

	test('what was written in Firebase can be stopped, however long it is', async () => {
		expect((await put({ version: 'etag-41', shown: false })).status).toBe(409);
		const long = {
			show: 'true',
			id: 9,
			title: 'x'.repeat(200),
			message: 'y'.repeat(3000),
			more: 1
		};
		others.settings = {
			parameters: { admin_announcement: { defaultValue: { value: JSON.stringify(long) } } }
		};
		const { version, everyone } = await get<Announced>('announcements');
		expect(everyone.announcement).toMatchObject({ shown: true });
		const ended = await server.as(EDITOR, 'PUT', '/lab/api/announcements', {
			version,
			to: 'everyone',
			shown: false
		});
		expect(ended.status).toBe(200);
		expect(stored()).toEqual({ ...long, show: false });
	});

	test('a text that an experiment picks is left to Firebase', async () => {
		const value = { experimentValue: { experimentId: 'e1', variantValue: [] } };
		others.settings = { parameters: { admin_announcement: { defaultValue: value } } };
		const { version, everyone } = await get<Announced>('announcements');
		expect(everyone).toMatchObject({ picked: true, announcement: null });
		expect((await put({ version })).status).toBe(422);
		expect(others.changes).toBe(41);
	});

	test('nothing is published without a text, or by someone who may only look', async () => {
		const { version } = await get<Announced>('announcements');
		for (const wrong of [
			{ title: ' ' },
			{ html: '' },
			{ html: undefined, message: 'All fine' },
			{ html: '<p> </p><script>x</script>' },
			{ html: `<p>${'x'.repeat(5001)}</p>` },
			{ title: 'x'.repeat(81) },
			{ to: undefined },
			{ to: "1.0'])" },
			{ shown: 1 }
		])
			expect((await put({ version, ...wrong })).status).toBe(400);
		await server.as(VIEWER, 'GET', '/lab/api/me');
		for (const [method, path] of [
			['GET', 'announcements'],
			['PUT', 'announcements'],
			['POST', 'announcement-images'],
			['GET', 'announcement-versions'],
			['GET', 'insights/services'],
			['POST', 'support']
		])
			expect(
				(await server.as(VIEWER, method, `/lab/api/${path}`, method === 'GET' ? undefined : {}))
					.status
			).toBe(403);
		expect(others.changes).toBe(41);
	});
});

describe('when they are not there', () => {
	test('without keys, each page can tell that it is not connected', async () => {
		server = await fresh({});
		expect(await refusal('insights/services')).toEqual([
			501,
			'the usage data is not connected yet'
		]);
		expect(await refusal('insights/crashes')).toEqual([501, 'Firebase is not connected yet']);
		expect(await refusal('announcements')).toEqual([501, 'Firebase is not connected yet']);
		const trail = await server.as(EDITOR, 'POST', '/lab/api/support', { code: DEMO_CODE });
		expect(await trail.json()).toMatchObject({
			steps: { problem: 'the usage data is not connected yet' },
			crashes: { problem: 'Firebase is not connected yet' }
		});
		await server.stop();
	});

	test('a wrong key, a refusal and an unreadable answer are told apart, and not kept', async () => {
		server = await fresh();
		const say = async (who: 'usage' | 'token' | 'crashes', answer: Response, path: string) => {
			others.broken.set(who, answer);
			const said = await refusal(path);
			others.broken.delete(who);
			return said;
		};
		const [usage, crashes] = ['insights/services', 'insights/crashes'];
		const no = (status: number) => new Response('no', { status });
		expect(await say('usage', no(401), usage)).toEqual([
			502,
			"Cloudflare doesn't accept the key on the server"
		]);
		expect(await say('usage', no(429), usage)).toEqual([
			502,
			'Cloudflare has been asked too often'
		]);
		expect(await say('usage', new Response('<html>'), usage)).toEqual([
			502,
			"Cloudflare's answer can't be read"
		]);
		expect(await say('token', no(400), crashes)).toEqual([
			502,
			"Google doesn't accept the key on the server"
		]);
		expect(await say('crashes', no(401), crashes)).toEqual([
			502,
			"Firebase doesn't accept the key on the server"
		]);
		expect(await say('crashes', no(403), crashes)).toEqual([
			502,
			'the key on the server lacks a role in Firebase'
		]);
		const off = new Response('{"reason": "SERVICE_DISABLED"}', { status: 403 });
		expect(await say('crashes', off, crashes)).toEqual([
			502,
			"Firebase's API isn't enabled in the Google Cloud project"
		]);
		expect(await say('crashes', no(500), crashes)).toEqual([502, 'Firebase answered 500']);
		expect(await get<ServiceReport[]>(usage)).toHaveLength(2);
		await server.stop();
	});

	test('a key that is not the file Google gives is noticed', async () => {
		others = new Elsewhere([], []);
		for (const FIREBASE_KEY of [
			'not JSON',
			'{"client_email":"a","private_key":"b","project_id":"c"}'
		]) {
			server = await Server.start({ ...others.bindings, FIREBASE_KEY }, undefined, others);
			expect((await refusal('insights/crashes'))[1]).toMatch(/^FIREBASE_KEY on the server/);
			await server.stop();
		}
	});
});

test('a support code forgives the letters that look like digits', () => {
	expect(diagnosticId('democ-ode42')).toBe('DEM0C0DE42');
	expect(diagnosticId('illo0-12345')).toBe('1110012345');
	expect(diagnosticId('ABCDE-1234U')).toBeNull();
});

test('the invented month has enough for every page', () => {
	const entries = demoUsage(NOW);
	expect(entries.length).toBeGreaterThan(10_000);
	expect(entries.some((e) => e.id === diagnosticId(DEMO_CODE))).toBe(true);
	expect(entries.every((e) => e.atMs < NOW)).toBe(true);
});
