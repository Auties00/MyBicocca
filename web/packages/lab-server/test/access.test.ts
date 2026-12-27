import { createHash } from 'node:crypto';
import { glob, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { generateKeyPair } from 'jose';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { Device, LiveMessage, Person, Profile } from '../src/protocol.ts';
import {
	ADMIN,
	EDITOR,
	OTHER_EDITOR,
	PHONES,
	Server,
	TEAM,
	VIEWER,
	accessToken,
	type SignIn
} from './server.ts';

const DATA = '/lab/api/U14';
const batch = (id: string) => ({
	id,
	base: 0,
	edits: [{ op: 'set', kind: 'checkpoint', id: 'c', fields: { name: 'c', floor: '1', x: 1, y: 1 } }]
});

let server: Server;
beforeAll(async () => {
	server = await Server.start();
});
afterAll(() => server.stop());

const status = async (response: Promise<{ status: number }>) => (await response).status;

const role = async (email: string) =>
	((await (await server.as(email, 'GET', '/lab/api/me')).json()) as { role: string }).role;
const setRole = (by: string, email: unknown, to: unknown) =>
	status(server.as(by, 'PUT', '/lab/api/people', { order: [], roles: [{ email, role: to }] }));
const listed = async () =>
	(await (await server.as(EDITOR, 'GET', '/lab/api/people')).json()) as Person[];

/** A signed-in person's open page, and what it has been told. */
async function listen(email: string) {
	const response = await server.raw(`${ADMIN}${DATA}/live`, {
		headers: {
			'Cf-Access-Jwt-Assertion': await accessToken(email),
			Origin: ADMIN,
			Upgrade: 'websocket'
		}
	});
	const socket = response.webSocket!;
	const messages: LiveMessage[] = [];
	socket.addEventListener('message', (e) => messages.push(JSON.parse(String(e.data))));
	socket.accept();
	return {
		socket,
		messages,
		last: (type: string) => expect.poll(() => messages.findLast((m) => m.type === type))
	};
}

describe('people', () => {
	const signIn = async (options: SignIn) =>
		status(
			server.raw(`${ADMIN}/lab/api/me`, {
				headers: { 'Cf-Access-Jwt-Assertion': await accessToken(EDITOR, options) }
			})
		);

	test('only a sign-in signed by our Access team for this app counts', async () => {
		expect(await signIn({})).toBe(200);
		expect(await signIn({ audience: 'another-app' })).toBe(401);
		expect(await signIn({ issuer: 'https://other.example.com' })).toBe(401);
		expect(await signIn({ expires: '-1m' })).toBe(401);
		expect(await signIn({ key: (await generateKeyPair('RS256')).privateKey })).toBe(401);
		expect(await status(server.raw(`${ADMIN}/lab/api/me`))).toBe(401);
		expect(await status(server.raw(`${ADMIN}/`))).toBe(401);
	});

	test('those in LAB_EDITORS always edit, whatever the case', async () => {
		expect(await role(EDITOR.toUpperCase())).toBe('editor');
		expect(await role(OTHER_EDITOR)).toBe('editor');
		expect(await role(VIEWER)).toBe('viewer');
	});

	test('viewers look but change nothing and download nothing', async () => {
		for (const path of ['/snapshot', '/grids', '/history', '/recordings', '/readings'])
			expect(await status(server.as(VIEWER, 'GET', DATA + path))).toBe(200);
		const refused: [string, string, unknown?][] = [
			['POST', `${DATA}/changes`, batch('viewer')],
			['POST', `${DATA}/readings`, []],
			['PUT', `${DATA}/grids/1`, {}],
			['DELETE', `${DATA}/clashes/1`],
			['DELETE', `${DATA}/recordings/x`],
			['GET', `${DATA}/recordings/x/zip`],
			['GET', `${DATA}/recordings/x`],
			['GET', `${DATA}/backups`],
			['POST', `${DATA}/backups`],
			['POST', `${DATA}/restore`, {}],
			['POST', '/lab/api/codes'],
			['GET', '/lab/api/devices'],
			['GET', '/lab/api/people'],
			['PUT', '/lab/api/people', { order: [], roles: [{ email: VIEWER, role: 'editor' }] }],
			['PUT', '/lab/api/profiles', { email: EDITOR, name: 'E', picture: null }],
			['PUT', '/lab/api/logins', { email: VIEWER, person: EDITOR }]
		];
		for (const [method, path, body] of refused)
			expect([method, path, await status(server.as(VIEWER, method, path, body))]).toEqual([
				method,
				path,
				403
			]);
	});

	test("another site can't use an editor's sign-in", async () => {
		const headers = { 'Cf-Access-Jwt-Assertion': await accessToken(EDITOR) };
		const post = (origin?: string) =>
			status(
				server.raw(`${ADMIN}${DATA}/changes`, {
					method: 'POST',
					headers: { ...headers, ...(origin ? { Origin: origin } : {}) },
					body: JSON.stringify(batch('forged'))
				})
			);
		expect(await post('https://evil.example')).toBe(403);
		expect(await post()).toBe(403);
		expect(await post(ADMIN)).toBe(200);
		const live = server.raw(`${ADMIN}${DATA}/live`, {
			headers: { ...headers, Upgrade: 'websocket', Origin: 'https://evil.example' }
		});
		expect(await status(live)).toBe(403);
	});
});

describe('choosing who edits', () => {
	const ADA = 'ada@example.org';
	const change = (id: string) => status(server.as(ADA, 'POST', `${DATA}/changes`, batch(id)));

	test('someone new looks until an editor lets them edit, and stops at once', async () => {
		expect(await setRole(EDITOR, ADA, 'editor')).toBe(404);
		expect(await role('Ada@Example.org')).toBe('viewer');
		expect(await listed()).toContainEqual({
			email: ADA,
			name: null,
			picture: null,
			logins: [ADA],
			role: 'viewer',
			always: false,
			seenAtMs: expect.any(Number)
		});
		expect(await change('ada-1')).toBe(403);

		expect(await setRole(EDITOR, 'ADA@example.org', 'editor')).toBe(200);
		expect(await role(ADA)).toBe('editor');
		expect(await change('ada-2')).toBe(200);

		expect(await setRole(EDITOR, ADA, 'viewer')).toBe(200);
		expect(await change('ada-3')).toBe(403);
	});

	test('nobody changes their own role, or that of someone in LAB_EDITORS', async () => {
		await role(OTHER_EDITOR);
		await role(ADA);
		await setRole(EDITOR, ADA, 'editor');
		expect(await setRole(ADA, ADA, 'viewer')).toBe(403);
		expect(await setRole(ADA, OTHER_EDITOR, 'viewer')).toBe(403);
		expect(await role(OTHER_EDITOR)).toBe('editor');
		expect(await listed()).toContainEqual(
			expect.objectContaining({ email: OTHER_EDITOR, role: 'editor', always: true })
		);
		expect(await setRole(EDITOR, ADA, 'owner')).toBe(400);
		expect(await setRole(EDITOR, 7, 'viewer')).toBe(400);
	});

	test('being taken out of LAB_EDITORS leaves a viewer', async () => {
		const kept = await mkdtemp(join(tmpdir(), 'lab-server-'));
		const devices = async (listed: string) => {
			const own = await Server.start({ LAB_EDITORS: listed }, kept);
			try {
				return await status(own.as(ADA, 'GET', '/lab/api/devices'));
			} finally {
				await own.stop();
			}
		};
		try {
			expect(await devices(`${EDITOR},${ADA}`)).toBe(200);
			expect(await devices(EDITOR)).toBe(403);
		} finally {
			await rm(kept, { recursive: true, force: true, maxRetries: 5 });
		}
	});

	test("a former editor's unused pairing code stops working", async () => {
		await role(ADA);
		await setRole(EDITOR, ADA, 'editor');
		const { code } = (await (await server.as(ADA, 'POST', '/lab/api/codes')).json()) as {
			code: string;
		};
		await setRole(EDITOR, ADA, 'viewer');
		const pair = server.raw(`${PHONES}/lab/api/pair`, {
			method: 'POST',
			body: JSON.stringify({ code, name: 'x' })
		});
		expect(await status(pair)).toBe(403);
	});

	test('open pages learn of a new role at once, or when they connect again', async () => {
		await role(ADA);
		await setRole(EDITOR, ADA, 'viewer');
		const page = await listen(ADA);
		await page.last('hello').toMatchObject({ role: 'viewer' });
		await setRole(EDITOR, ADA, 'editor');
		await page.last('you').toEqual({ type: 'you', id: ADA, role: 'editor' });
		const again = await listen(ADA);
		await again.last('hello').toMatchObject({ role: 'editor' });
		page.socket.close();
		again.socket.close();
	});

	test('the order stays, with newcomers after it, and a bad one changes nothing', async () => {
		await role(ADA);
		await role(VIEWER);
		await setRole(EDITOR, ADA, 'viewer');
		const arrange = (order: string[], roles: unknown[] = []) =>
			status(server.as(EDITOR, 'PUT', '/lab/api/people', { order, roles }));
		const first = async (n: number) => (await listed()).slice(0, n).map((p) => p.email);

		expect(await arrange([VIEWER, 'Ada@example.org'])).toBe(200);
		expect(await first(2)).toEqual([VIEWER, ADA]);
		await role('aaa@example.org');
		expect(await first(2)).toEqual([VIEWER, ADA]);

		const promoted = [{ email: ADA, role: 'editor' }];
		expect(await arrange([ADA, 'stranger@example.org'], promoted)).toBe(404);
		expect(await arrange([ADA], [...promoted, { email: EDITOR, role: 'viewer' }])).toBe(403);
		expect(await first(2)).toEqual([VIEWER, ADA]);
		expect(await role(ADA)).toBe('viewer');
		expect(await arrange([ADA, VIEWER], promoted)).toBe(200);
		expect(await first(2)).toEqual([ADA, VIEWER]);
		expect(await role(ADA)).toBe('editor');
	});
});

describe('names and pictures', () => {
	const ADA = 'ada@example.org';
	const save = (email: string, name: string | null, picture: string | null, by = EDITOR) =>
		status(server.as(by, 'PUT', '/lab/api/profiles', { email, name, picture }));
	const upload = async (content: string, type = 'image/webp', by = EDITOR) => {
		const sha = createHash('sha256').update(content).digest('hex');
		const sent = server.raw(`${ADMIN}/lab/api/pictures/${sha}`, {
			method: 'PUT',
			headers: {
				'Cf-Access-Jwt-Assertion': await accessToken(by),
				Origin: ADMIN,
				'Content-Type': type
			},
			body: content
		});
		return { sha, status: await status(sent) };
	};
	const seen = (by: string, sha: string) =>
		status(server.as(by, 'GET', `/lab/api/pictures/${sha}`));

	test('everyone sees them, open pages hear of them, and an old picture is deleted', async () => {
		await role(ADA);
		await role(VIEWER);
		const page = await listen(VIEWER);
		const first = await upload('first');
		expect(first.status).toBe(200);
		expect(await save('Ada@example.org', ' Ada ', first.sha)).toBe(200);
		await page.last('profiles').toBeTruthy();
		const profiles = (await (
			await server.as(VIEWER, 'GET', '/lab/api/profiles')
		).json()) as Profile[];
		expect(profiles).toContainEqual({
			email: ADA,
			name: 'Ada',
			picture: first.sha,
			logins: [ADA]
		});
		expect(await seen(VIEWER, first.sha)).toBe(200);

		expect(await save(VIEWER, null, first.sha)).toBe(200);
		const second = await upload('second');
		expect(await save(ADA, 'Ada', second.sha)).toBe(200);
		expect(await seen(EDITOR, first.sha)).toBe(200);
		expect(await save(VIEWER, null, null)).toBe(200);
		expect(await seen(EDITOR, first.sha)).toBe(404);
		page.socket.close();
	});

	test('a viewer changes their own, and nobody else can through a phone', async () => {
		await role(VIEWER);
		const own = await upload('own', 'image/webp', VIEWER);
		expect(own.status).toBe(200);
		expect(await save('Viewer@example.org', 'Vera', own.sha, VIEWER)).toBe(200);
		expect(await listed()).toContainEqual(
			expect.objectContaining({ email: VIEWER, name: 'Vera', role: 'viewer' })
		);
		const { token } = await server.pairPhone('Not a person');
		const profile = { email: VIEWER, name: 'x', picture: null };
		expect(await status(server.phone(token, 'PUT', '/lab/api/profiles', profile))).toBe(403);
	});

	test('nonsense is refused', async () => {
		await role(ADA);
		expect(await save(ADA, 'x'.repeat(61), null)).toBe(400);
		expect(await save(ADA, 'Ada', 'https://pictures.example.com/ada.png')).toBe(400);
		expect(await save(ADA, 'Ada', '0'.repeat(64))).toBe(409);
		expect(await save('stranger@example.org', 'Stranger', null)).toBe(404);
		expect((await upload('<svg/>', 'image/svg+xml')).status).toBe(415);
		expect((await upload('x'.repeat(201 * 1024))).status).toBe(413);
	});

	test('a picture can come from an address, if it is one', async () => {
		const get = (url: unknown) => server.as(EDITOR, 'POST', '/lab/api/linked-picture', { url });
		const found = await get('https://pictures.example.com/ada.png');
		expect([found.status, found.headers.get('Content-Type'), await found.text()]).toEqual([
			200,
			'image/png',
			'a picture'
		]);
		for (const [url, refused] of [
			['http://pictures.example.com/ada.png', 400],
			['https://user:pass@pictures.example.com/ada.png', 400],
			['data:image/png;base64,AAAA', 400],
			[7, 400],
			['https://pictures.example.com/page', 422],
			['https://pictures.example.com/drawing.svg', 422],
			['https://pictures.example.com/huge.jpg', 422],
			['https://pictures.example.com/missing.png', 422]
		] as const)
			expect([url, await status(get(url))]).toEqual([url, refused]);
	});
});

describe('several logins for one person', () => {
	const ADA = 'ada@example.org';
	const HOME = 'ada@home.example';
	const WORK = 'ada@work.example';
	const link = (email: unknown, person: unknown, by = EDITOR) =>
		status(server.as(by, 'PUT', '/lab/api/logins', { email, person }));
	const me = async (login: string) => (await server.as(login, 'GET', '/lab/api/me')).json();
	const find = async (login: string) => (await listed()).find((p) => p.logins.includes(login))!;

	/** Everyone apart, looking only and without a name. */
	beforeEach(async () => {
		for (const login of [ADA, HOME, WORK]) {
			await role(login);
			await link(login, null);
		}
		for (const email of [ADA, HOME, WORK]) {
			await setRole(EDITOR, email, 'viewer');
			await server.as(EDITOR, 'PUT', '/lab/api/profiles', { email, name: null, picture: null });
		}
	});

	const nameThem = (email: string, name: string) =>
		server.as(EDITOR, 'PUT', '/lab/api/profiles', { email, name, picture: null });

	test('they become one person, who may edit if any of them could', async () => {
		await setRole(EDITOR, HOME, 'editor');
		await nameThem(HOME, 'Ada');
		expect(await link('Ada@Home.example', ADA)).toBe(200);
		expect(await me(HOME)).toMatchObject({ id: ADA, name: HOME, role: 'editor' });
		expect(await me(ADA)).toMatchObject({ id: ADA, name: ADA, role: 'editor' });
		expect(await find(HOME)).toMatchObject({
			email: ADA,
			name: 'Ada',
			logins: [ADA, HOME],
			role: 'editor'
		});
		expect((await listed()).filter((p) => p.email === HOME)).toEqual([]);

		// Not a person any more, so nothing can be done to it as if it were.
		expect(await setRole(EDITOR, HOME, 'viewer')).toBe(404);
		const profile = { email: HOME, name: 'x', picture: null };
		expect(await status(server.as(EDITOR, 'PUT', '/lab/api/profiles', profile))).toBe(404);
		expect(await link(HOME, WORK)).toBe(404);
	});

	test('unlinked, each may do what it could before', async () => {
		await setRole(EDITOR, HOME, 'editor');
		await nameThem(HOME, 'Home');
		await nameThem(ADA, 'Ada');
		await link(HOME, ADA);
		expect(await link(HOME, null)).toBe(200);
		expect(await find(ADA)).toMatchObject({ name: 'Ada', logins: [ADA], role: 'viewer' });
		expect(await find(HOME)).toMatchObject({ name: 'Home', logins: [HOME], role: 'editor' });
		expect(await link(HOME, null)).toBe(404);
	});

	test('someone made a viewer stays one with every login, linked or not', async () => {
		await setRole(EDITOR, HOME, 'editor');
		await link(HOME, ADA);
		const { code } = (await (await server.as(HOME, 'POST', '/lab/api/codes')).json()) as {
			code: string;
		};
		expect(await setRole(EDITOR, ADA, 'viewer')).toBe(200);
		expect([await role(ADA), await role(HOME)]).toEqual(['viewer', 'viewer']);
		await link(HOME, null);
		expect([await role(ADA), await role(HOME)]).toEqual(['viewer', 'viewer']);
		const body = JSON.stringify({ code, name: 'x' });
		expect(await status(server.raw(`${PHONES}/lab/api/pair`, { method: 'POST', body }))).toBe(403);
	});

	test('a login in LAB_EDITORS keeps the whole person an editor', async () => {
		await role(OTHER_EDITOR);
		await link(OTHER_EDITOR, ADA);
		expect(await find(ADA)).toMatchObject({ email: ADA, role: 'editor', always: true });
		expect(await setRole(EDITOR, ADA, 'viewer')).toBe(403);
		expect(await link(OTHER_EDITOR, null)).toBe(200);
		expect(await role(OTHER_EDITOR)).toBe('editor');
		expect(await role(ADA)).toBe('viewer');
	});

	test('whoever is linked brings their other logins along', async () => {
		await link(HOME, ADA);
		await link(ADA, WORK);
		expect(await find(HOME)).toMatchObject({ email: WORK, logins: [WORK, ADA, HOME] });
		expect(await me(HOME)).toMatchObject({ id: WORK });
	});

	test('nobody makes themselves a viewer by unlinking', async () => {
		await setRole(EDITOR, HOME, 'editor');
		await link(HOME, ADA);
		expect(await link(HOME, null, ADA)).toBe(403);
		expect(await role(ADA)).toBe('editor');
		expect(await link(HOME, null, HOME)).toBe(200);
		expect([await role(ADA), await role(HOME)]).toEqual(['viewer', 'editor']);
	});

	test('open pages learn who they are now, and count as one person', async () => {
		await setRole(EDITOR, ADA, 'editor');
		const [ada, home, viewer] = [await listen(ADA), await listen(HOME), await listen(VIEWER)];
		await home.last('hello').toMatchObject({ id: HOME, role: 'viewer' });
		await link(HOME, ADA);
		await home.last('you').toEqual({ type: 'you', id: ADA, role: 'editor' });
		const theirs = () => {
			const people = viewer.messages.findLast((m) => m.type === 'people')!;
			return people.people.map((p) => p.id).filter((id) => id === ADA || id === HOME);
		};
		await expect.poll(theirs).toEqual([ADA]);
		const at = { floor: '1', x: 1, y: 2, item: null };
		home.socket.send(JSON.stringify({ type: 'at', at }));
		await viewer.last('at').toEqual({ type: 'at', id: ADA, at });
		const later = await listen(HOME);
		await later.last('hello').toMatchObject({ id: ADA, role: 'editor' });

		await link(HOME, null);
		await home.last('you').toEqual({ type: 'you', id: HOME, role: 'viewer' });
		await ada.last('you').toEqual({ type: 'you', id: ADA, role: 'editor' });
		await expect.poll(theirs).toEqual([ADA, HOME]);
		for (const page of [ada, home, later, viewer]) page.socket.close();
	});

	test('the page of someone who may now edit hears so', async () => {
		await setRole(EDITOR, HOME, 'editor');
		const ada = await listen(ADA);
		await ada.last('hello').toMatchObject({ role: 'viewer' });
		await link(HOME, ADA);
		await ada.last('you').toMatchObject({ role: 'editor' });
		await link(HOME, null);
		await ada.last('you').toMatchObject({ role: 'viewer' });
		ada.socket.close();
	});

	test('the history names the login that was used', async () => {
		await setRole(EDITOR, ADA, 'editor');
		await link(HOME, ADA);
		const edit = { ...batch('from-home'), edits: [{ ...batch('').edits[0], id: 'by-home' }] };
		expect(await status(server.as(HOME, 'POST', `${DATA}/changes`, edit))).toBe(200);
		const history = server.as(VIEWER, 'GET', `${DATA}/history?kind=checkpoint&id=by-home`);
		expect(await (await history).json()).toMatchObject([{ by: HOME }]);
	});

	test('nonsense is refused, and only people link', async () => {
		expect(await link(ADA, ADA)).toBe(404);
		expect(await link('stranger@example.org', ADA)).toBe(404);
		expect(await link(ADA, 'stranger@example.org')).toBe(404);
		expect(await link(7, ADA)).toBe(400);
		expect(await link(ADA, undefined)).toBe(400);
		expect(await link(ADA, HOME, WORK)).toBe(403);
		const { token } = await server.pairPhone('Not a person');
		const wanted = { email: ADA, person: HOME };
		expect(await status(server.phone(token, 'PUT', '/lab/api/logins', wanted))).toBe(403);
	});
});

describe('where everyone is', () => {
	const ADA = 'ada@example.org';
	const at = { floor: '1', x: 3, y: 4.5, item: 'beacon b1' };
	const say = (page: { socket: { send(text: string): void } }, message: unknown) =>
		page.socket.send(typeof message === 'string' ? message : JSON.stringify(message));

	test('other pages hear it, and those who come later see it', async () => {
		const ada = await listen(ADA);
		const viewer = await listen(VIEWER);
		await viewer.last('hello').toBeTruthy();
		say(ada, { type: 'at', at });
		await viewer.last('at').toEqual({ type: 'at', id: ADA, at });
		const later = await listen(EDITOR);
		await later.last('hello').toMatchObject({
			people: expect.arrayContaining([expect.objectContaining({ id: ADA, at })])
		});

		const second = await listen(ADA);
		await second.last('hello').toMatchObject({
			people: expect.arrayContaining([expect.objectContaining({ id: ADA, at })])
		});
		say(ada, { type: 'at', at: null });
		await viewer.last('at').toEqual({ type: 'at', id: ADA, at: null });
		for (const page of [ada, viewer, later, second]) page.socket.close();
	});

	test('nonsense is ignored', async () => {
		const ada = await listen(ADA);
		const viewer = await listen(VIEWER);
		await viewer.last('hello').toBeTruthy();
		for (const wrong of [
			'not json',
			'x'.repeat(2000),
			{ type: 'role', role: 'editor' },
			{ type: 'at', at: { ...at, x: '3' } },
			{ type: 'at', at: { ...at, floor: '<b>' } },
			{ type: 'at', at: { ...at, item: 'secret b1' } },
			{ type: 'at', at: { ...at, item: 'beacon b1 b2' } }
		])
			say(ada, wrong);
		const fine = { ...at, item: null };
		say(ada, { type: 'at', at: { ...fine, extra: 1 } });
		await viewer.last('at').toEqual({ type: 'at', id: ADA, at: fine });
		expect(viewer.messages.filter((m) => m.type === 'at')).toHaveLength(1);
		for (const page of [ada, viewer]) page.socket.close();
	});
});

test('a store from before names, order and models existed opens as it was', async () => {
	const kept = await mkdtemp(join(tmpdir(), 'lab-server-'));
	const using = async <T>(what: (own: Server) => Promise<T>) => {
		const own = await Server.start({}, kept);
		try {
			return await what(own);
		} finally {
			await own.stop();
		}
	};
	try {
		const { token } = await using(async (own) => {
			await own.as(VIEWER, 'GET', '/lab/api/me');
			return own.pairPhone('Old phone');
		});
		let found = 0;
		for await (const file of glob('**/*LabRegistry*/*.sqlite', { cwd: kept })) {
			if (file.includes('metadata')) continue;
			const db = new DatabaseSync(join(kept, file));
			for (const [table, column] of [
				['people', 'name'],
				['people', 'picture'],
				['people', 'place'],
				['people', 'same_as'],
				['devices', 'model']
			])
				db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
			db.close();
			found++;
		}
		expect(found).toBe(1);
		await using(async (own) => {
			const get = async (path: string) => (await own.as(EDITOR, 'GET', path)).json();
			expect(await status(own.phone(token, 'GET', `${DATA}/snapshot`))).toBe(200);
			expect(await get('/lab/api/devices')).toMatchObject([{ name: 'Old phone', model: null }]);
			expect(await get('/lab/api/people')).toContainEqual(
				expect.objectContaining({ email: VIEWER, role: 'viewer', name: null, picture: null })
			);
		});
	} finally {
		await rm(kept, { recursive: true, force: true, maxRetries: 5 });
	}
});

describe('phones', () => {
	test('a code pairs one phone, once', async () => {
		const { code } = (await (await server.as(EDITOR, 'POST', '/lab/api/codes')).json()) as {
			code: string;
		};
		const pair = (c: string) =>
			server.raw(`${PHONES}/lab/api/pair`, {
				method: 'POST',
				body: JSON.stringify({ code: c, name: 'A1' })
			});
		const typed = `${code.slice(0, 4).toLowerCase()}-${code.slice(4)}`;
		expect(await status(pair(typed))).toBe(200);
		expect(await status(pair(code))).toBe(403);
	});

	test('guessing codes is stopped, even for a right one', async () => {
		const own = await Server.start();
		try {
			const pair = (code: string) =>
				status(
					own.raw(`${PHONES}/lab/api/pair`, {
						method: 'POST',
						body: JSON.stringify({ code, name: 'x' })
					})
				);
			for (let i = 0; i < 10; i++) expect(await pair('AAAAAAAA')).toBe(403);
			const { code } = (await (await own.as(EDITOR, 'POST', '/lab/api/codes')).json()) as {
				code: string;
			};
			expect(await pair(code)).toBe(429);
		} finally {
			await own.stop();
		}
	});

	test('a removed phone is out at once, and phones manage no phones', async () => {
		const { token, id } = await server.pairPhone();
		expect(await status(server.phone(token, 'POST', `${DATA}/changes`, batch('phone')))).toBe(200);
		expect(await status(server.phone(token, 'GET', '/lab/api/devices'))).toBe(403);
		expect(await status(server.phone(token, 'POST', '/lab/api/codes'))).toBe(403);
		expect(await status(server.phone(token, 'GET', '/lab/api/people'))).toBe(403);
		const promote = { order: [], roles: [{ email: VIEWER, role: 'editor' }] };
		expect(await status(server.phone(token, 'PUT', '/lab/api/people', promote))).toBe(403);
		expect(await status(server.as(EDITOR, 'DELETE', `/lab/api/devices/${id}`))).toBe(200);
		expect(await status(server.phone(token, 'GET', `${DATA}/snapshot`))).toBe(401);
	});

	test('a phone says what it is with any request, and an older Lab that says nothing keeps it', async () => {
		const { token, id } = await server.pairPhone('Says');
		const model = async () => {
			const all = (await (await server.as(EDITOR, 'GET', '/lab/api/devices')).json()) as Device[];
			return all.find((d) => d.id === id)!.model;
		};
		const ask = (says?: string) => server.phone(token, 'GET', `${DATA}/readings`, undefined, says);
		expect(await model()).toBeNull();
		await ask('DEMO-1');
		expect(await model()).toBe('DEMO-1');
		await ask();
		await ask('x'.repeat(61));
		expect(await model()).toBe('DEMO-1');
	});

	test('the list of phones never shows a token', async () => {
		const { token } = await server.pairPhone('Listed');
		const text = await (await server.as(EDITOR, 'GET', '/lab/api/devices')).text();
		expect(text).toContain('Listed');
		expect(text).not.toContain(token);
		expect(text).not.toMatch(/hash/i);
	});
});

describe('doors', () => {
	test('each host takes only its own kind of sign-in', async () => {
		const { token } = await server.pairPhone();
		const access = { 'Cf-Access-Jwt-Assertion': await accessToken(EDITOR) };
		const bearer = { Authorization: `Bearer ${token}` };
		const me = (host: string, headers: Record<string, string>) =>
			status(server.raw(`${host}/lab/api/me`, { headers }));
		expect(await me(PHONES, bearer)).toBe(200);
		expect(await me(PHONES, access)).toBe(401);
		expect(await me(ADMIN, bearer)).toBe(401);
		expect(await me('https://mybicocca-admin.example.workers.dev', access)).toBe(404);
		expect(await status(server.raw(`${PHONES}/`, { headers: bearer }))).toBe(404);
	});

	test('the local test sign-in works on localhost and nowhere else', async () => {
		const local = await Server.start({ LAB_DEV_USER: EDITOR });
		try {
			const me = (host: string, headers = {}) =>
				status(local.raw(`${host}/lab/api/me`, { headers }));
			expect(await me('http://localhost:8787')).toBe(200);
			expect(await me(ADMIN)).toBe(401);
			expect(await me(PHONES)).toBe(401);
			expect(await me('https://evil.example')).toBe(404);
			expect(await me(ADMIN, { Host: 'localhost' })).toBe(401);
		} finally {
			await local.stop();
		}
		expect(await status(server.raw('http://localhost:8787/lab/api/me'))).toBe(404);
	});

	test('without its Access settings the server lets nobody in', async () => {
		for (const unset of ['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD']) {
			const open = await Server.start({ [unset]: '' });
			try {
				const response = open.raw(`${ADMIN}/lab/api/me`, {
					headers: { 'Cf-Access-Jwt-Assertion': await accessToken(EDITOR, { issuer: TEAM }) }
				});
				expect(await status(response)).toBe(401);
			} finally {
				await open.stop();
			}
		}
	});
});
