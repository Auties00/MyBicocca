import { createHash, randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { BackupFile, Recording } from '../src/protocol.ts';
import { ADMIN, EDITOR, PHONES, Server, VIEWER, accessToken } from './server.ts';

const DATA = '/lab/api/U14';
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

let server: Server;
let token: string;
beforeAll(async () => {
	server = await Server.start();
	({ token } = await server.pairPhone());
});
afterAll(() => server.stop());

const putBytes = (path: string, bytes: Uint8Array, headers: Record<string, string>) =>
	server.raw(PHONES + DATA + path, {
		method: 'PUT',
		headers: {
			Authorization: `Bearer ${token}`,
			'Content-Length': String(bytes.byteLength),
			...headers
		},
		body: bytes
	});

test('a recording comes back byte for byte, and its details can be edited later', async () => {
	const zip = randomBytes(3_000_000);
	const manifest =
		'{ "setup": {"test_id": "E5"},\n  "phone": {"label": "A1"}, "clock": {"wall_ms": 1} }';
	const info = { name: 'walk', venueRev: 3, sha256: sha(zip), manifest };
	const putInfo = (body: unknown) =>
		server.phone(token, 'PUT', `${DATA}/recordings/rec-1/info`, body);

	expect((await putInfo(info)).status).toBe(409);
	expect((await putBytes('/recordings/rec-1/zip', zip, { 'X-Lab-Sha256': sha(zip) })).status).toBe(
		200
	);
	expect((await putInfo(info)).status).toBe(200);

	const back = await server.phone(token, 'GET', `${DATA}/recordings/rec-1/zip`);
	expect(sha(new Uint8Array(await back.arrayBuffer()))).toBe(sha(zip));

	const renamed = { ...info, name: 'walk-2', manifest: manifest.replace('E5', 'E6') };
	expect((await putInfo(renamed)).status).toBe(200);
	const [listed] = (await (
		await server.as(VIEWER, 'GET', `${DATA}/recordings`)
	).json()) as Recording[];
	expect(listed).toMatchObject({
		id: 'rec-1',
		name: 'walk-2',
		venueRev: 3,
		size: zip.byteLength,
		uploadedBy: 'Phone A1',
		durationMs: null,
		setup: { test_id: 'E6' }
	});
	expect(await (await server.phone(token, 'GET', `${DATA}/recordings/rec-1`)).text()).toBe(
		renamed.manifest
	);

	expect((await server.as(EDITOR, 'DELETE', `${DATA}/recordings/rec-1`)).status).toBe(200);
	expect((await server.phone(token, 'GET', `${DATA}/recordings/rec-1/zip`)).status).toBe(404);
	expect(await (await server.as(EDITOR, 'GET', `${DATA}/recordings`)).json()).toEqual([]);
});

test("a recording's length runs from its first reading to its last, whatever the stream", async () => {
	const zip = randomBytes(100);
	await putBytes('/recordings/rec-long/zip', zip, { 'X-Lab-Sha256': sha(zip) });
	const streams = {
		acc: { rows: 9, first_t_ns: 5_000_000_000, last_t_ns: 64_000_000_000 },
		ble: { rows: 4, first_t_ns: 6_000_000_000, last_t_ns: 66_500_000_000 },
		rtt: { rows: 0, first_t_ns: 0, last_t_ns: 0 }
	};
	const info = {
		name: 'long',
		venueRev: 3,
		sha256: sha(zip),
		manifest: JSON.stringify({ streams })
	};
	await server.phone(token, 'PUT', `${DATA}/recordings/rec-long/info`, info);
	const all = (await (await server.as(VIEWER, 'GET', `${DATA}/recordings`)).json()) as Recording[];
	expect(all.find((r) => r.id === 'rec-long')).toMatchObject({
		durationMs: 61_500,
		rows: { acc: 9, ble: 4, rtt: 0 }
	});
	await server.as(EDITOR, 'DELETE', `${DATA}/recordings/rec-long`);
});

test('a damaged upload is refused and leaves nothing behind', async () => {
	const zip = randomBytes(1000);
	const other = sha(randomBytes(10));
	expect((await putBytes('/recordings/rec-2/zip', zip, { 'X-Lab-Sha256': other })).status).toBe(
		422
	);
	expect((await server.phone(token, 'GET', `${DATA}/recordings/rec-2/zip`)).status).toBe(404);
	expect((await putBytes(`/photos/${other}`, zip, { 'Content-Type': 'image/jpeg' })).status).toBe(
		422
	);
});

test('photos are images only, and viewers can see them', async () => {
	const photo = randomBytes(5000);
	const path = `/photos/${sha(photo)}`;
	expect((await putBytes(path, photo, { 'Content-Type': 'text/html' })).status).toBe(415);
	expect((await putBytes(path, photo, { 'Content-Type': 'image/jpeg' })).status).toBe(200);
	const seen = await server.as(VIEWER, 'GET', DATA + path);
	expect(seen.headers.get('Content-Type')).toBe('image/jpeg');
	expect(sha(new Uint8Array(await seen.arrayBuffer()))).toBe(sha(photo));
});

test('a backup restores everything into an empty server, and only an empty one', async () => {
	const edit = (id: string, x: number) =>
		server.as(EDITOR, 'POST', `${DATA}/changes`, {
			id,
			base: 0,
			edits: [
				{ op: 'set', kind: 'checkpoint', id: 'kept', fields: { name: 'CP0', floor: '1', x, y: 1 } }
			]
		});
	await edit('b1', 1);
	await edit('b2', 2);
	const { name } = (await (await server.as(EDITOR, 'POST', `${DATA}/backups`)).json()) as {
		name: string;
	};
	const files = (await (await server.as(EDITOR, 'GET', `${DATA}/backups`)).json()) as BackupFile[];
	expect(files.map((f) => f.name)).toEqual([name]);
	const file = await server.as(EDITOR, 'GET', `${DATA}/backups/${name}`);
	const bytes = new Uint8Array(await file.arrayBuffer());
	expect(JSON.parse(gunzipSync(bytes).toString()).building).toBe('U14');

	const restore = async (to: Server) =>
		to.raw(`${ADMIN}${DATA}/restore`, {
			method: 'POST',
			headers: { 'Cf-Access-Jwt-Assertion': await accessToken(EDITOR), Origin: ADMIN },
			body: bytes
		});
	expect((await restore(server)).status).toBe(409);

	const empty = await Server.start();
	try {
		expect((await restore(empty)).status).toBe(200);
		for (const path of ['/snapshot', '/snapshot?at=1', '/history', '/recordings', '/grids'])
			expect(await (await empty.as(EDITOR, 'GET', DATA + path)).json()).toEqual(
				await (await server.as(EDITOR, 'GET', DATA + path)).json()
			);
	} finally {
		await empty.stop();
	}
});
