import { openToAll, placeImages, takeImage, tellAll } from './announcement.ts';
import { actorOf, doorOf, fromOwnPage, isSignedIn, modelOf } from './auth.ts';
import { isVersionName } from './audience.ts';
import { ACTOR_HEADER, backupPrefix } from './building.ts';
import { buildingStub, buildings, registryStub, type Env } from './env.ts';
import { announce, announced, crashes, parseChange, reportsOf } from './firebase.ts';
import { fromHex, toHex } from './hex.ts';
import { fail, json, picture, readJson, readUpTo } from './http.ts';
import {
	API,
	MAX_NAME,
	MAX_PHOTO_BYTES,
	MAX_PICTURE_BYTES,
	MAX_RECORDING_BYTES,
	MAX_TAG_NAME,
	PLATFORMS,
	diagnosticId,
	type Actor,
	type Arrangement,
	type BackupFile,
	type Deed,
	type Known,
	type Link,
	type Me,
	type Platform,
	type Profile,
	type RecordingInfo,
	type Tag,
	type Trail,
	type UsedVersion
} from './protocol.ts';
import { pullPage } from './pulls.ts';
import type { Refusal } from './registry.ts';
import { AREAS, may, parseRights, type Area, type Level } from './rights.ts';
import { isId, isRecord } from './schema.ts';
import { SourceError, answer } from './source.ts';
import { services, steps, usage, webErrors } from './usage.ts';

export { LabBuilding } from './building.ts';
export { LabRegistry } from './registry.ts';

const SHA256 = /^[0-9a-f]{64}$/;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
/** The web Lab redraws what it gets from another site, so more kinds will do there. */
const LINKED_TYPES = [...PHOTO_TYPES, 'image/gif', 'image/avif'];
const MAX_LINKED_BYTES = 10 * 1024 * 1024;
const LINK_WAIT_MS = 10_000;
/** The account's own paths that have a second part; any other longer path is a building's. */
const ACCOUNT_LISTS = ['devices', 'insights', 'people', 'pictures', 'pulls', 'tags'];

/** Everything a request must be allowed to do. */
type Needs = [Area, Exclude<Level, 'none'>][];

const MANAGE_PEOPLE: Needs = [['people', 'edit']];
const PAIR: Needs = [['phones', 'edit']];

/** What a person needs for each account request. Anything that isn't here doesn't exist. */
const ACCOUNT_NEEDS: Record<string, Needs> = {
	'GET profiles': [],
	'PUT profiles': [],
	'GET pictures': [],
	'PUT pictures': [],
	'POST linked-picture': [],
	'GET people': [['people', 'view']],
	'GET tags': [['people', 'view']],
	'PUT people': MANAGE_PEOPLE,
	'PUT logins': MANAGE_PEOPLE,
	'PUT tags': MANAGE_PEOPLE,
	'DELETE tags': MANAGE_PEOPLE,
	'GET devices': [['phones', 'view']],
	'POST codes': PAIR,
	'DELETE devices': PAIR,
	'GET pulls': [['pulls', 'view']],
	'GET insights': [['insights', 'view']],
	'POST support': [['support', 'view']],
	'GET announcements': [['announcements', 'view']],
	'PUT announcements': [['announcements', 'edit']],
	'POST announcement-images': [['announcements', 'edit']],
	'GET announcement-versions': [['announcements', 'edit']],
	// Everyone hears only of the areas they may see.
	'GET deeds': []
};

const SEE_MAP: Needs = [['map', 'view']];
const CHANGE_MAP: Needs = [['map', 'edit']];
const KEEP_RECORDINGS: Needs = [['recordings', 'edit']];
/** They hold the recordings' details too. */
const BACK_UP: Needs = [...CHANGE_MAP, ...KEEP_RECORDINGS];

/** The same for a building's requests, by people and devices. */
const BUILDING_NEEDS: Record<string, Needs> = {
	'GET snapshot': SEE_MAP,
	'GET history': SEE_MAP,
	'GET edited': SEE_MAP,
	'GET clashes': SEE_MAP,
	'GET readings': SEE_MAP,
	'GET grids': SEE_MAP,
	'GET photos': SEE_MAP,
	'GET here': SEE_MAP,
	'GET live': SEE_MAP,
	'POST changes': CHANGE_MAP,
	'DELETE clashes': CHANGE_MAP,
	'POST readings': CHANGE_MAP,
	'PUT grids': CHANGE_MAP,
	'PUT photos': CHANGE_MAP,
	'GET recordings': [['recordings', 'view']],
	'GET recordings/…': KEEP_RECORDINGS,
	'PUT recordings/…': KEEP_RECORDINGS,
	'DELETE recordings/…': KEEP_RECORDINGS,
	'GET backups': BACK_UP,
	'POST backups': BACK_UP,
	'POST restore': BACK_UP
};

/** Null if `actor` may; otherwise what to answer. */
function barred({ rights }: Actor, needs: Needs | undefined): Response | null {
	if (!needs) return fail(404, 'nothing here');
	return needs.every(([area, level]) => may(rights, area, level))
		? null
		: fail(403, "your tags don't allow that");
}

const REFUSALS: Record<Refusal, [status: number, why: string]> = {
	unknown: [404, 'no such person, login or tag'],
	admin: [403, 'only an admin can change that for an admin, or make someone one'],
	fixed: [403, "the server's own settings make them an admin"],
	own: [403, 'nobody changes what they may do themselves'],
	beyond: [403, 'you can only give or take away what you may do yourself'],
	taken: [409, 'that name is taken'],
	needed: [403, 'everyone new gets that tag'],
	full: [409, 'there are too many tags']
};

const recordingKey = (building: string, id: string) => `recordings/${building}/${id}.zip`;
const photoKey = (building: string, sha: string) => `photos/${building}/${sha}`;
const pictureKey = (sha: string) => `people/${sha}`;

export default {
	async fetch(request, env): Promise<Response> {
		const url = new URL(request.url);
		const door = doorOf(url, env);
		if (!door) return fail(404, 'nothing here');
		const isApi = url.pathname.startsWith(`${API}/`);
		const path = url.pathname.slice(API.length).split('/').filter(Boolean);

		if (isApi && door !== 'admin' && request.method === 'POST' && path[0] === 'pair')
			return pair(request, env);
		const forAll = door === 'admin' ? null : openToAll(request, url, env);
		if (forAll) return forAll;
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

/** The commit that is asked about, if any. */
function commitOf(request: Request): string | null {
	const commit = new URL(request.url).searchParams.get('commit') ?? '';
	return /^[0-9a-f]{40}$/.test(commit) ? commit : null;
}

/** Who is asking, and everything that isn't about one building. Only for people. */
async function account(
	request: Request,
	env: Env,
	path: string[],
	actor: Actor
): Promise<Response> {
	const [list, id] = path;
	const what = `${request.method} ${list}`;
	const registry = registryStub(env);
	if (what === 'GET me') {
		const about = actor.kind === 'person' ? await registry.person(actor.name) : {};
		return json({ ...actor, buildings: buildings(env), ...about } satisfies Me);
	}
	if (actor.kind !== 'person') return fail(403, 'people only');
	const no = barred(actor, ACCOUNT_NEEDS[what]);
	if (no) return no;
	const everywhere = (tell: (of: ReturnType<typeof buildingStub>) => Promise<unknown>) =>
		Promise.all(buildings(env).map((b) => tell(buildingStub(env, b))));
	/** What to answer to a change of who may do what, after telling every open page. */
	const settled = async (done: 'done' | Refusal) => {
		if (done !== 'done') return fail(...REFUSALS[done]);
		const people = await registry.people();
		await everywhere((b) => b.tellPeople(people));
		return json({});
	};
	switch (what) {
		case 'GET profiles': {
			const people = await registry.people();
			const others = may(actor.rights, 'map', 'view') || may(actor.rights, 'people', 'view');
			return json(
				people
					.filter((p) => others || p.email === actor.id)
					.map(({ email, name, picture, logins }): Known => ({ email, name, picture, logins }))
			);
		}
		case 'GET pictures':
		case 'PUT pictures':
			return photo(request, env, pictureKey, id, MAX_PICTURE_BYTES);
		case 'POST linked-picture':
			return linkedPicture(await readJson(request, 4096));
		case 'PUT profiles': {
			const profile = parseProfile(await readJson(request, 4096));
			if (!profile) return fail(400, 'an email, a name and a picture are needed');
			if (profile.email !== actor.id && !may(actor.rights, 'people', 'edit'))
				return fail(403, "your tags don't let you change how others are shown");
			if (profile.picture !== null && !(await env.FILES.head(pictureKey(profile.picture))))
				return fail(409, 'send the picture first');
			const done = await registry.setProfile(profile);
			if (!done) return fail(404, 'no such person');
			if (done.unused) await env.FILES.delete(pictureKey(done.unused));
			await everywhere((b) => b.tellProfiles());
			return json({});
		}
		case 'POST codes':
			return json(await registry.createCode(actor.name));
		case 'GET devices':
			return json(await registry.devices());
		case 'DELETE devices': {
			if (!isId(id) || !(await registry.revoke(id, actor.name))) return fail(404, 'no such device');
			await everywhere((b) => b.disconnect(id));
			return json({});
		}
		case 'GET people':
			return json(await registry.people());
		case 'PUT people': {
			const wanted = parseArrangement(await readJson(request, 256 * 1024));
			if (!wanted) return fail(400, 'an order and tags are needed');
			return settled(await registry.arrange(wanted, actor.name));
		}
		case 'GET tags':
			return json(await registry.tags());
		case 'PUT tags': {
			const tag = parseTag(id, await readJson(request, 4096));
			if (!tag) return fail(400, 'a name, a colour and rights are needed');
			return settled(await registry.saveTag(tag, actor.name));
		}
		case 'DELETE tags':
			return settled(await registry.deleteTag(id ?? '', actor.name));
		case 'PUT logins': {
			const wanted = parseLink(await readJson(request, 4096));
			if (!wanted) return fail(400, 'a login and a person are needed');
			return settled(await registry.link(wanted, actor.name));
		}
		case 'GET pulls':
			if (!/^[1-9]\d{0,6}$/.test(id ?? ''))
				return fail(400, 'the number of a pull request is needed');
			return json(await pullPage(env, id, commitOf(request)));
		case 'GET deeds':
			return json(await registry.deeds(AREAS.filter((area) => may(actor.rights, area, 'view'))));
		case 'POST announcement-images':
			return takeImage(request, env);
		case 'GET insights':
		case 'POST support':
		case 'GET announcements':
		case 'GET announcement-versions':
		case 'PUT announcements':
			try {
				return await elsewhere(what, request, env, id, (deed) =>
					registry.note({ by: actor.name, ...deed })
				);
			} catch (e) {
				if (!(e instanceof SourceError)) throw e;
				return fail(e.status, e.message);
			}
		default:
			return fail(404, 'nothing here');
	}
}

/** What other services know about the apps. `note` puts down what someone did there. */
async function elsewhere(
	what: string,
	request: Request,
	env: Env,
	id: string | undefined,
	note: (deed: Pick<Deed, 'area' | 'what' | 'to'> & { detail?: string }) => Promise<unknown>
): Promise<Response> {
	switch (what) {
		case 'GET insights': {
			const platform = new URL(request.url).searchParams.get('platform') as Platform | null;
			if (id === 'services') return json(await services(env));
			if (id === 'crashes') return json(await crashes(env));
			if (id === 'web-errors') return json(await webErrors(env));
			if (id !== 'usage') return fail(404, 'nothing here');
			if (platform !== null && !PLATFORMS.includes(platform)) return fail(400, 'no such platform');
			return json(await usage(env, platform));
		}
		case 'POST support': {
			const body = await readJson(request, 1024);
			const install = isRecord(body) && typeof body.code === 'string' && diagnosticId(body.code);
			if (!install) return fail(400, 'a support code has ten letters and digits');
			const code = `${install.slice(0, 5)}-${install.slice(5)}`;
			// The code stays out of it: it would tell everyone whose data was looked at.
			await note({ area: 'support', what: 'looked-up', to: '' });
			const [sent, reported] = await Promise.all([
				answer(steps(env, install)),
				answer(reportsOf(env, code))
			]);
			return json({ code, steps: sent, crashes: reported } satisfies Trail);
		}
		case 'PUT announcements': {
			const change = parseChange(env, await readJson(request, 256 * 1024));
			if (typeof change === 'string') return fail(400, change);
			if (change.shown && !(await placeImages(env, change.blocks)))
				return fail(409, 'send the image first');
			const { before, now } = await announce(env, change);
			await tellAll(env, now.everyone.announcement);
			await note({
				area: 'announcements',
				what: !change.shown
					? 'ended-announcement'
					: before?.shown && !change.again
						? 'changed-announcement'
						: 'announced',
				to: (change.shown ? change.title : before?.title) ?? '',
				detail: change.to
			});
			return json(now);
		}
		case 'GET announcement-versions': {
			const { versions } = await usage(env, 'android');
			return json(
				versions.flatMap(({ app, installs }): UsedVersion[] =>
					isVersionName(app) ? [{ app, installs }] : []
				)
			);
		}
		default:
			return json(await announced(env));
	}
}

const isWords = (v: unknown): v is string[] =>
	Array.isArray(v) && v.every((one) => typeof one === 'string');

function parseArrangement(v: unknown): Arrangement | null {
	if (!isRecord(v) || !isWords(v.order) || !Array.isArray(v.tags)) return null;
	const tags: Arrangement['tags'] = [];
	for (const t of v.tags as unknown[]) {
		if (!isRecord(t) || typeof t.email !== 'string' || !isWords(t.tags)) return null;
		const { admin } = t;
		if (admin !== undefined && typeof admin !== 'boolean') return null;
		tags.push({ email: t.email.toLowerCase(), tags: t.tags, admin });
	}
	return { order: v.order.map((email) => email.toLowerCase()), tags };
}

function parseTag(id: string | undefined, v: unknown): Tag | null {
	if (!isId(id) || !isRecord(v) || typeof v.name !== 'string') return null;
	const name = v.name.trim().replaceAll(/\s+/g, ' ');
	const rights = parseRights(v.rights);
	const { hue } = v;
	if (!name || name.length > MAX_TAG_NAME || !rights) return null;
	if (typeof hue !== 'number' || !Number.isInteger(hue) || hue < 0 || hue > 359) return null;
	return { id, name, hue, rights };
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

async function building(
	request: Request,
	url: URL,
	env: Env,
	path: string[],
	actor: Actor
): Promise<Response> {
	const [name, what, id, part] = path;
	const reads = request.method === 'GET';
	const kind = what === 'recordings' && id !== undefined ? 'recordings/…' : what;
	const no = barred(actor, BUILDING_NEEDS[`${request.method} ${kind}`]);
	if (no) return no;
	if (id !== undefined ? !isId(id) : request.method === 'DELETE') return fail(400, 'bad id');

	if (what === 'photos')
		return photo(request, env, (sha) => photoKey(name, sha), id, MAX_PHOTO_BYTES);
	if (what === 'backups' && reads)
		return id === undefined ? listBackups(env, name) : backupFile(env, name, id);
	if (what === 'restore') {
		if (!request.body) return fail(400, 'expected a backup');
		const unpacked = request.body.pipeThrough(new DecompressionStream('gzip'));
		return forward(request, url, env, name, actor, unpacked);
	}
	if (what === 'recordings' && id !== undefined) {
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
		if (request.method === 'DELETE') {
			await env.FILES.delete(key);
			const done = await forward(request, url, env, name, actor, null);
			const gone = (await done.clone().json()) as { name?: string };
			if (gone.name)
				await registryStub(env).note({
					by: actor.name,
					area: 'recordings',
					what: 'deleted-recording',
					to: gone.name
				});
			return done;
		}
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
