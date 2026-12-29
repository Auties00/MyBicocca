import { actorOf, doorOf, fromOwnPage, isSignedIn, modelOf } from './auth.ts';
import { ACTOR_HEADER, backupPrefix } from './building.ts';
import { buildingStub, buildings, registryStub, type Env } from './env.ts';
import { fail, json, readJson, readUpTo } from './http.ts';
import {
	API,
	MAX_NAME,
	MAX_PHOTO_BYTES,
	MAX_PICTURE_BYTES,
	MAX_RECORDING_BYTES,
	type Actor,
	type Arrangement,
	type BackupFile,
	type Known,
	type Link,
	type Profile,
	type RecordingInfo,
	type Role
} from './protocol.ts';
import { isId, isRecord } from './schema.ts';

export { LabBuilding } from './building.ts';
export { LabRegistry } from './registry.ts';

const SHA256 = /^[0-9a-f]{64}$/;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/** The web Lab redraws what it gets from another site, so more kinds will do there. */
const LINKED_TYPES = [...PHOTO_TYPES, 'image/gif', 'image/avif'];
const MAX_LINKED_BYTES = 10 * 1024 * 1024;
const LINK_WAIT_MS = 10_000;
/** The account's own paths that have a second part; any other longer path is a building's. */
const ACCOUNT_LISTS = ['devices', 'people', 'pictures'];

const recordingKey = (building: string, id: string) => `recordings/${building}/${id}.zip`;
const photoKey = (building: string, sha: string) => `photos/${building}/${sha}`;
const pictureKey = (sha: string) => `people/${sha}`;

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
		if (path.length === 1 || ACCOUNT_LISTS.includes(path[0]))
			return account(request, env, path, actor);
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
	const paired = await registryStub(env).pair(body.code, name, modelOf(request));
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
	const [list, id] = path;
	const what = `${request.method} ${list}`;
	if (what === 'GET me') return json({ ...actor, buildings: buildings(env) });
	if (actor.kind !== 'person') return fail(403, 'people only');
	const registry = registryStub(env);
	if (what === 'GET profiles') {
		const people = await registry.people();
		return json(
			people.map(({ email, name, picture, logins }): Known => ({ email, name, picture, logins }))
		);
	}
	const everywhere = (tell: (of: ReturnType<typeof buildingStub>) => Promise<unknown>) =>
		Promise.all(buildings(env).map((b) => tell(buildingStub(env, b))));
	switch (what) {
		case 'GET pictures':
		case 'PUT pictures':
			return photo(request, env, pictureKey, id, MAX_PICTURE_BYTES);
		case 'POST linked-picture':
			return linkedPicture(await readJson(request, 4096));
		case 'PUT profiles': {
			const profile = parseProfile(await readJson(request, 4096));
			if (!profile) return fail(400, 'an email, a name and a picture are needed');
			if (actor.role !== 'editor' && profile.email !== actor.id)
				return fail(403, 'only editors change how others are shown');
			if (profile.picture !== null && !(await env.FILES.head(pictureKey(profile.picture))))
				return fail(409, 'send the picture first');
			const done = await registry.setProfile(profile);
			if (!done) return fail(404, 'no such person');
			if (done.unused) await env.FILES.delete(pictureKey(done.unused));
			await everywhere((b) => b.tellProfiles());
			return json({});
		}
	}
	if (actor.role !== 'editor') return fail(403, 'editors only');
	const tellPeople = async () => {
		const people = await registry.people();
		await everywhere((b) => b.tellPeople(people));
		return json({});
	};
	switch (what) {
		case 'POST codes':
			return json(await registry.createCode(actor.name));
		case 'GET devices':
			return json(await registry.devices());
		case 'DELETE devices': {
			if (!isId(id) || !(await registry.revoke(id))) return fail(404, 'no such device');
			await everywhere((b) => b.disconnect(id));
			return json({});
		}
		case 'GET people':
			return json(await registry.people());
		case 'PUT people': {
			const wanted = parseArrangement(await readJson(request, 256 * 1024));
			if (!wanted) return fail(400, 'an order and roles are needed');
			if (wanted.roles.some((r) => r.email === actor.id))
				return fail(403, 'another editor has to change your role');
			const done = await registry.arrange(wanted);
			if (done === 'always') return fail(403, 'always an editor, by LAB_EDITORS');
			if (done === 'unknown') return fail(404, 'no such person');
			return tellPeople();
		}
		case 'PUT logins': {
			const wanted = parseLink(await readJson(request, 4096));
			if (!wanted) return fail(400, 'a login and a person are needed');
			const done = await registry.link(wanted, actor.name);
			if (done === 'unknown') return fail(404, 'no such login or person');
			if (done === 'own')
				return fail(403, 'it would leave you a viewer, so another editor has to do it');
			return tellPeople();
		}
		default:
			return fail(404, 'nothing here');
	}
}

const isRole = (v: unknown): v is Role => v === 'editor' || v === 'viewer';

function parseArrangement(v: unknown): Arrangement | null {
	if (!isRecord(v) || !Array.isArray(v.order) || !Array.isArray(v.roles)) return null;
	if (!v.order.every((email) => typeof email === 'string')) return null;
	const roles: Arrangement['roles'] = [];
	for (const r of v.roles as unknown[]) {
		if (!isRecord(r) || typeof r.email !== 'string' || !isRole(r.role)) return null;
		roles.push({ email: r.email.toLowerCase(), role: r.role });
	}
	return { order: v.order.map((email: string) => email.toLowerCase()), roles };
}

function parseLink(v: unknown): Link | null {
	if (!isRecord(v) || typeof v.email !== 'string') return null;
	if (v.person !== null && typeof v.person !== 'string') return null;
	return { email: v.email.toLowerCase(), person: v.person?.toLowerCase() ?? null };
}

function parseProfile(v: unknown): Profile | null {
	if (!isRecord(v) || typeof v.email !== 'string') return null;
	const { name, picture } = v;
	if (name !== null && (typeof name !== 'string' || name.trim().length > MAX_NAME)) return null;
	if (picture !== null && (typeof picture !== 'string' || !SHA256.test(picture))) return null;
	return { email: v.email.toLowerCase(), name: name?.trim() || null, picture };
}

/** Passes on a picture from another site, which a browser usually may not read by itself. */
async function linkedPicture(body: unknown): Promise<Response> {
	const url = isRecord(body) && typeof body.url === 'string' ? URL.parse(body.url) : null;
	if (url?.protocol !== 'https:' || url.username || url.password)
		return fail(400, 'an https address is needed');
	try {
		const found = await fetch(url, {
			headers: { Accept: LINKED_TYPES.join(', ') },
			signal: AbortSignal.timeout(LINK_WAIT_MS)
		});
		const type = found.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() ?? '';
		if (!found.ok || !found.body) return fail(422, 'that address has no picture');
		if (!LINKED_TYPES.includes(type)) {
			await found.body.cancel();
			return fail(422, "that address isn't a picture");
		}
		const bytes = await readUpTo(found.body, MAX_LINKED_BYTES);
		return bytes ? picture(bytes, type, 'no-store') : fail(422, 'that picture is too big');
	} catch {
		return fail(422, "that address didn't answer");
	}
}

function picture(body: BodyInit, type: string, cache: string): Response {
	return new Response(body, {
		headers: {
			'Content-Type': type,
			'Cache-Control': cache,
			'X-Content-Type-Options': 'nosniff',
			'Content-Security-Policy': "default-src 'none'"
		}
	});
}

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

	if (what === 'photos')
		return photo(request, env, (sha) => photoKey(name, sha), id, MAX_PHOTO_BYTES);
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
	keyOf: (sha: string) => string,
	sha: string | undefined,
	maxBytes: number
): Promise<Response> {
	if (!sha || !SHA256.test(sha)) return fail(400, 'bad photo name');
	const key = keyOf(sha);
	if (request.method === 'GET') {
		const found = await env.FILES.get(key);
		if (!found) return fail(404, 'no such photo');
		const type = found.httpMetadata?.contentType ?? 'application/octet-stream';
		return picture(found.body, type, 'private, max-age=31536000, immutable');
	}
	if (request.method !== 'PUT') return fail(404, 'nothing here');
	const type = request.headers.get('Content-Type') ?? '';
	if (!PHOTO_TYPES.includes(type)) return fail(415, 'only JPEG, PNG or WebP');
	if (Number(request.headers.get('Content-Length')) > maxBytes) return fail(413, 'too big');
	const bytes = await request.arrayBuffer();
	if (bytes.byteLength > maxBytes) return fail(413, 'too big');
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
