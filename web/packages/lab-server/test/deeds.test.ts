import { createHash, randomBytes } from 'node:crypto';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { Deed, Edited } from '../src/protocol.ts';
import { NO_RIGHTS, complete, type Rights } from '../src/rights.ts';
import { EDITOR, PHONES, Server } from './server.ts';

const ADA = 'ada@example.org';
const HOME = 'ada@home.example';
const DATA = '/lab/api/U14';

let server: Server;
beforeEach(async () => {
	server = await Server.start();
	for (const who of [ADA, HOME]) await server.as(who, 'GET', '/lab/api/me');
});
afterEach(() => server.stop());

const act = async (method: string, path: string, body?: unknown, who = EDITOR) =>
	(await server.as(who, method, `/lab/api/${path}`, body)).status;
const saveTag = (id: string, name: string, rights: Partial<Rights>) =>
	act('PUT', `tags/${id}`, { name, hue: 30, rights: complete({ ...NO_RIGHTS, ...rights }) });
const setTags = (email: string, ...tags: string[]) =>
	act('PUT', 'people', { order: [], tags: [{ email, tags }] });
const get = async <T>(path: string, who = EDITOR) => {
	const response = await server.as(who, 'GET', `/lab/api/${path}`);
	expect(response.status).toBe(200);
	return (await response.json()) as T;
};
/** The oldest first, without when it was. */
const told = async (who = EDITOR) =>
	(await get<Deed[]>('deeds', who))
		.map(({ by, area, what, to, detail }) => [by, area, what, to, detail])
		.toReversed();

async function record(token: string, name: string) {
	const zip = randomBytes(50);
	const sha256 = createHash('sha256').update(zip).digest('hex');
	const put = await server.raw(`${PHONES}${DATA}/recordings/rec-1/zip`, {
		method: 'PUT',
		headers: { Authorization: `Bearer ${token}`, 'Content-Length': '50', 'X-Lab-Sha256': sha256 },
		body: zip
	});
	expect(put.status).toBe(200);
	const info = { name, venueRev: null, sha256, manifest: '{}' };
	const path = `${DATA}/recordings/rec-1/info`;
	expect((await server.phone(token, 'PUT', path, info)).status).toBe(200);
}

test('what people do to tags and each other is noted, but not what changed nothing', async () => {
	expect(await saveTag('nav', 'Nav team', { map: 'view' })).toBe(200);
	expect(await saveTag('nav', 'Nav', { map: 'edit' })).toBe(200);
	expect(await setTags(ADA, 'viewer', 'nav')).toBe(200);
	expect(await setTags(ADA, 'viewer', 'nav')).toBe(200);
	expect(await setTags(ADA)).toBe(200);
	for (const admin of [true, true, false, false]) {
		const wanted = { order: [], tags: [{ email: ADA, tags: [], admin }] };
		expect(await act('PUT', 'people', wanted)).toBe(200);
	}
	expect(await act('PUT', 'logins', { email: HOME, person: ADA })).toBe(200);
	expect(await act('PUT', 'logins', { email: HOME, person: null })).toBe(200);
	expect(await act('DELETE', 'tags/nav')).toBe(200);
	// Refused, so nothing was done.
	expect(await setTags(EDITOR, 'viewer')).toBe(403);
	expect(await told()).toEqual(
		[
			['made-tag', 'Nav team', ''],
			['changed-tag', 'Nav', ''],
			['gave-tags', ADA, 'Nav'],
			['took-tags', ADA, 'Viewer, Nav'],
			['gave-admin', ADA, ''],
			['took-admin', ADA, ''],
			['linked', ADA, HOME],
			['unlinked', ADA, HOME],
			['deleted-tag', 'Nav', '']
		].map((deed) => [EDITOR, 'people', ...deed])
	);
});

test('phones and recordings that go are noted by the names they had', async () => {
	const { token, id } = await server.pairPhone('Phone A');
	await record(token, 'Long corridor');
	expect(await act('DELETE', 'U14/recordings/rec-1')).toBe(200);
	// There is nothing left to delete.
	await act('DELETE', 'U14/recordings/rec-1');
	expect(await get('U14/recordings')).toEqual([]);
	expect(await act('DELETE', `devices/${id}`)).toBe(200);
	expect(await act('DELETE', `devices/${id}`)).toBe(404);
	expect(await told()).toEqual([
		[EDITOR, 'phones', 'paired', 'Phone A', ''],
		[EDITOR, 'recordings', 'deleted-recording', 'Long corridor', ''],
		[EDITOR, 'phones', 'removed-device', 'Phone A', '']
	]);
});

test('everyone hears only of the areas they may see', async () => {
	const { token } = await server.pairPhone('Phone A');
	await record(token, 'Walk');
	await act('DELETE', 'U14/recordings/rec-1');
	await saveTag('map', 'Map', { map: 'view' });
	await saveTag('walks', 'Walks', { recordings: 'view' });
	await setTags(ADA, 'map');
	expect(await told(ADA)).toEqual([]);
	await setTags(ADA, 'walks');
	expect((await told(ADA)).map((d) => d[2])).toEqual(['deleted-recording']);
	await setTags(ADA);
	expect(await told(ADA)).toEqual([]);
	expect((await server.phone(token, 'GET', '/lab/api/deeds')).status).toBe(403);
});

test('changes to the map are counted by who made them, each thing once', async () => {
	const { token } = await server.pairPhone('Phone A');
	const checkpoint = (id: string, x: number) => ({
		op: 'set',
		kind: 'checkpoint',
		id,
		fields: { name: id, floor: '1', x, y: 2 }
	});
	const batch = (id: string, ...edits: unknown[]) => ({ id, base: 0, edits });
	const send = (body: unknown) => act('POST', 'U14/changes', body);
	expect(await send(batch('a', checkpoint('c1', 1), checkpoint('c2', 1)))).toBe(200);
	expect(await send(batch('b', checkpoint('c1', 5)))).toBe(200);
	const path = `${DATA}/changes`;
	const phone = await server.phone(token, 'POST', path, batch('c', checkpoint('c3', 1)));
	expect(phone.status).toBe(200);
	const edited = await get<Edited[]>('U14/edited');
	expect(edited).toHaveLength(2);
	expect(edited).toContainEqual({
		atMs: expect.any(Number),
		by: EDITOR,
		kind: 'checkpoint',
		count: 2
	});
	expect(edited).toContainEqual(expect.objectContaining({ by: 'Phone A', count: 1 }));
	await setTags(ADA);
	expect((await server.as(ADA, 'GET', `${DATA}/edited`)).status).toBe(403);
});
