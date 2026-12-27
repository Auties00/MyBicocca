import { actorOf, doorOf, fromOwnPage, isSignedIn } from './auth.ts';
import { ACTOR_HEADER, backupPrefix } from './building.ts';
import { buildingStub, buildings, editors, registryStub, type Env } from './env.ts';
import { fail, json, readJson } from './http.ts';
import {
	API,
	MAX_PHOTO_BYTES,
	MAX_RECORDING_BYTES,
	type Actor,
	type BackupFile,
	type RecordingInfo,
	type Role
} from './protocol.ts';
import { isId, isRecord } from './schema.ts';

export { LabBuilding } from './building.ts';
export { LabRegistry } from './registry.ts';

const SHA256 = /^[0-9a-f]{64}$/;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const recordingKey = (building: string, id: string) => `recordings/${building}/${id}.zip`;
const photoKey = (building: string, sha: string) => `photos/${building}/${sha}`;

const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16));
const toHex = (bytes: ArrayBuffer | undefined) =>
	bytes && [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

export default {
	async fetch(request, env): Promise<Response> {
		const url = new URL(request.url);
		const door = doorOf(url, env);
		if (!door) return fail(404, 'nothing here');
		const isApi = url.pathname.startsWith(`${API}/`);
		const path = url.pathname.slice(API.length).split('/').filter(Boolean);

		if (isApi && door !== 'admin' && request.method === 'POST' && path[0] === 'pair')
			return pair(request, env);
		if (!isApi) {
			if (door === 'api') return fail(404, 'nothing here');
			if (!(await isSignedIn(request, url, env))) return fail(401, 'sign in first');
			return page(await env.ASSETS.fetch(request));
		}

		const actor = await actorOf(request, url, env);
		if (!actor) return fail(401, 'sign in first');
		if (!fromOwnPage(request, url, actor)) return fail(403, 'wrong origin');
		if (path.length === 1 || path[0] === 'devices') return account(request, env, path, actor);
		if (!buildings(env).includes(path[0])) return fail(404, 'no such building');
		return building(request, url, env, path, actor);
	}
} satisfies ExportedHandler<Env>;

/** No other site may show the web Lab inside itself and have an editor click on it unawares. */
function page(response: Response): Response {
	const out = new Response(response.body, response);
	out.headers.set('Content-Security-Policy', "frame-ancestors 'none'");
	return out;
}

async function pair(request: Request, env: Env): Promise<Response> {
	const body = await readJson(request, 4096);
	const name = isRecord(body) && typeof body.name === 'string' ? body.name.trim() : '';
	if (!isRecord(body) || typeof body.code !== 'string' || !name || name.length > 80)
		return fail(400, 'a code and a name are needed');
	const paired = await registryStub(env).pair(body.code, name);
	if (paired === 'slow') return fail(429, 'too many wrong codes, wait ten minutes');
	if (paired === 'wrong') return fail(403, 'wrong or expired code');
	return json(paired);
}

/** Who is asking, who else comes here, and the paired devices. Only people manage these. */
async function account(
	request: Request,
	env: Env,
	path: string[],
	actor: Actor
): Promise<Response> {
	const what = `${request.method} ${path[0]}`;
	if (what === 'GET me') return json({ ...actor, buildings: buildings(env) });
	if (actor.kind !== 'person' || actor.role !== 'editor') return fail(403, 'editors only');
	const registry = registryStub(env);
	switch (what) {
		case 'POST codes':
			return json(await registry.createCode(actor.name));
		case 'GET devices':
			return json(await registry.devices());
		case 'DELETE devices': {
			if (!isId(path[1]) || !(await registry.revoke(path[1]))) return fail(404, 'no such device');
			await Promise.all(buildings(env).map((b) => buildingStub(env, b).disconnect(path[1])));
			return json({});
		}
		case 'GET people':
			return json(await registry.people());
		case 'PUT people': {
			const body = await readJson(request, 4096);
			if (!isRecord(body) || typeof body.email !== 'string' || !isRole(body.role))
				return fail(400, 'an email and a role are needed');
			const email = body.email.toLowerCase();
			if (email === actor.id) return fail(403, 'another editor has to change your role');
			if (editors(env).includes(email)) return fail(403, 'always an editor, by LAB_EDITORS');
			const { role } = body;
			if (!(await registry.setRole(email, role))) return fail(404, 'no such person');
			await Promise.all(buildings(env).map((b) => buildingStub(env, b).tellRole(email, role)));
			return json({});
		}
		default:
			return fail(404, 'nothing here');
	}
}

const isRole = (v: unknown): v is Role => v === 'editor' || v === 'viewer';

async function building(
	request: Request,
	url: URL,
	env: Env,
	path: string[],
	actor: Actor
): Promise<Response> {
	const [name, what, id, part] = path;
	const reads = request.method === 'GET';
	if (!reads && actor.role !== 'editor') return fail(403, 'editors only');
	if (id !== undefined ? !isId(id) : request.method === 'DELETE') return fail(400, 'bad id');

	if (what === 'photos') return photo(request, env, name, id);
	if (what === 'backups' && reads) {
		if (actor.role !== 'editor') return fail(403, 'editors only');
		return id === undefined ? listBackups(env, name) : backupFile(env, name, id);
	}
	if (what === 'restore') {
		if (!request.body) return fail(400, 'expected a backup');
		const unpacked = request.body.pipeThrough(new DecompressionStream('gzip'));
		return forward(request, url, env, name, actor, unpacked);
	}
	if (what === 'recordings' && id !== undefined) {
		if (actor.role !== 'editor') return fail(403, 'editors only');
		const key = recordingKey(name, id);
		if (part === 'zip') {
			if (reads) return recordingZip(env, key);
			return request.method === 'PUT' ? putZip(request, env, key) : fail(404, 'nothing here');
		}
		if (request.method === 'PUT' && part === 'info') {
			const info = parseInfo(await readJson(request, 1024 * 1024));
			if (!info) return fail(400, "not a recording's details");
			const zip = await env.FILES.head(key);
			if (!zip || toHex(zip.checksums.sha256) !== info.sha256)
				return fail(409, 'send the zip first');
			return forward(request, url, env, name, actor, JSON.stringify({ info, size: zip.size }));
		}
		if (request.method === 'DELETE') await env.FILES.delete(key);
	}
	return forward(request, url, env, name, actor, request.body);
}

function forward(
	request: Request,
	url: URL,
	env: Env,
	name: string,
	actor: Actor,
	body: BodyInit | null
): Promise<Response> {
	const headers = new Headers({ [ACTOR_HEADER]: encodeURIComponent(JSON.stringify(actor)) });
	const upgrade = request.headers.get('Upgrade');
	if (upgrade) headers.set('Upgrade', upgrade);
	return buildingStub(env, name).fetch(
		new Request(url, {
			method: request.method,
			headers,
			body: request.method === 'GET' ? null : body
		})
	);
}

async function putZip(request: Request, env: Env, key: string): Promise<Response> {
	const sha256 = request.headers.get('X-Lab-Sha256') ?? '';
	const size = Number(request.headers.get('Content-Length'));
	if (!SHA256.test(sha256) || !request.body || !size)
		return fail(400, 'a zip and its hash are needed');
	if (size > MAX_RECORDING_BYTES) return fail(413, 'too big');
	try {
		await env.FILES.put(key, request.body, {
			sha256: fromHex(sha256),
			httpMetadata: { contentType: 'application/zip' }
		});
	} catch (e) {
		console.error('recording upload refused', e);
		return fail(422, 'the zip arrived damaged');
	}
	return json({});
}

async function recordingZip(env: Env, key: string): Promise<Response> {
	const zip = await env.FILES.get(key);
	if (!zip) return fail(404, 'no such recording');
	return new Response(zip.body, {
		headers: {
			'Content-Type': 'application/zip',
			'Content-Length': String(zip.size),
			'Content-Disposition': 'attachment',
			'Cache-Control': 'no-store'
		}
	});
}

function parseInfo(v: unknown): RecordingInfo | null {
	if (!isRecord(v)) return null;
	const { name, venueRev, sha256, manifest } = v;
	if (typeof name !== 'string' || !name || name.length > 200) return null;
	if (venueRev !== null && !Number.isSafeInteger(venueRev)) return null;
	if (typeof sha256 !== 'string' || !SHA256.test(sha256) || typeof manifest !== 'string')
		return null;
	try {
		if (!isRecord(JSON.parse(manifest))) return null;
	} catch {
		return null;
	}
	return { name, venueRev: venueRev as number | null, sha256, manifest };
}

/** Photos are named by their own hash, so one never changes under its name. */
async function photo(
	request: Request,
	env: Env,
	building: string,
	sha: string | undefined
): Promise<Response> {
	if (!sha || !SHA256.test(sha)) return fail(400, 'bad photo name');
	const key = photoKey(building, sha);
	if (request.method === 'GET') {
		const found = await env.FILES.get(key);
		if (!found) return fail(404, 'no such photo');
		return new Response(found.body, {
			headers: {
				'Content-Type': found.httpMetadata?.contentType ?? 'application/octet-stream',
				'Cache-Control': 'private, max-age=31536000, immutable',
				'X-Content-Type-Options': 'nosniff',
				'Content-Security-Policy': "default-src 'none'"
			}
		});
	}
	if (request.method !== 'PUT') return fail(404, 'nothing here');
	const type = request.headers.get('Content-Type') ?? '';
	if (!PHOTO_TYPES.includes(type)) return fail(415, 'only JPEG, PNG or WebP');
	if (Number(request.headers.get('Content-Length')) > MAX_PHOTO_BYTES) return fail(413, 'too big');
	const bytes = await request.arrayBuffer();
	if (bytes.byteLength > MAX_PHOTO_BYTES) return fail(413, 'too big');
	if (toHex(await crypto.subtle.digest('SHA-256', bytes)) !== sha)
		return fail(422, 'the photo arrived damaged');
	await env.FILES.put(key, bytes, { httpMetadata: { contentType: type } });
	return json({});
}

async function listBackups(env: Env, building: string): Promise<Response> {
	const prefix = backupPrefix(building);
	const { objects } = await env.FILES.list({ prefix });
	const files: BackupFile[] = objects.map((o) => ({
		name: o.key.slice(prefix.length),
		size: o.size,
		takenAtMs: o.uploaded.getTime()
	}));
	return json(files.sort((a, b) => b.takenAtMs - a.takenAtMs));
}

async function backupFile(env: Env, building: string, name: string): Promise<Response> {
	const file = await env.FILES.get(backupPrefix(building) + name);
	if (!file) return fail(404, 'no such backup');
	return new Response(file.body, {
		headers: { 'Content-Type': 'application/gzip', 'Cache-Control': 'no-store' }
	});
}
