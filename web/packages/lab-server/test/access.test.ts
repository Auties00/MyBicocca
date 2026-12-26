import { generateKeyPair } from 'jose';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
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

	test('the editor list decides who edits, whatever the case', async () => {
		const role = async (email: string) =>
			((await (await server.as(email, 'GET', '/lab/api/me')).json()) as { role: string }).role;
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
			['GET', '/lab/api/devices']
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
		expect(await status(server.as(EDITOR, 'DELETE', `/lab/api/devices/${id}`))).toBe(200);
		expect(await status(server.phone(token, 'GET', `${DATA}/snapshot`))).toBe(401);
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
