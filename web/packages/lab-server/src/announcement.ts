import { imageUrl, publicUrl, registryStub, type Env } from './env.ts';
import { announced } from './firebase.ts';
import { toHex } from './hex.ts';
import { imageAt, type Block } from './html.ts';
import { fail, json, picture, readUpTo } from './http.ts';
import { imageIn } from './image.ts';
import {
	ANNOUNCEMENT,
	ANNOUNCEMENT_IMAGES,
	MAX_IMAGE_BYTES,
	MAX_IMAGE_PX,
	type Announcement,
	type AnnouncementImage,
	type OpenAnnouncement
} from './protocol.ts';
import { SourceError } from './source.ts';

/** Everyone can read what is under this, so nothing else may be kept there. */
const imageKey = (sha: string) => `announcements/${sha}`;

/**
 * All that this server tells someone without a token: the announcement and its images. Null for any
 * other address, which stays closed.
 */
export function openToAll(request: Request, url: URL, env: Env): Promise<Response> | null {
	if (request.method !== 'GET') return null;
	if (url.pathname === ANNOUNCEMENT) return cached(url, () => shownNow(env));
	if (!url.pathname.startsWith(ANNOUNCEMENT_IMAGES)) return null;
	const sha = url.pathname.slice(ANNOUNCEMENT_IMAGES.length);
	return /^[0-9a-f]{64}$/.test(sha) ? cached(url, () => image(env, sha)) : null;
}

/** By the path alone, so that nobody gets past what is kept with a query of their own. */
async function cached(url: URL, find: () => Promise<Response>): Promise<Response> {
	const key = url.origin + url.pathname;
	const known = await caches.default.match(key);
	if (known) return known;
	const found = await find();
	if (found.headers.get('Cache-Control')?.startsWith('public'))
		await caches.default.put(key, found.clone());
	return found;
}

async function shownNow(env: Env): Promise<Response> {
	const known = await lastKnown(env);
	return Response.json(known ?? { error: "the announcement isn't known right now" }, {
		status: known ? 200 : 503,
		headers: {
			'Cache-Control': 'public, max-age=60',
			'Access-Control-Allow-Origin': env.WEB_ORIGIN,
			'X-Content-Type-Options': 'nosniff'
		}
	});
}

/** From Google only when it is this request's turn to ask; what was known before if that fails. */
async function lastKnown(env: Env): Promise<OpenAnnouncement | null> {
	const registry = registryStub(env);
	const { known, turn } = await registry.openAnnouncement();
	if (turn === null) return known;
	try {
		const found = open((await announced(env)).everyone.announcement);
		await registry.keepAnnouncement(found, turn);
		return found;
	} catch (e) {
		if (!(e instanceof SourceError)) throw e;
		return known;
	}
}

const open = (now: Announcement | null): OpenAnnouncement => ({
	announcement: now?.shown ? { id: now.id, title: now.title, html: now.html } : null
});

/** Shows a change to everyone without waiting until Google is asked again. */
export async function tellAll(env: Env, now: Announcement | null): Promise<void> {
	await registryStub(env).keepAnnouncement(open(now));
	// Only where this runs; elsewhere it takes up to a minute.
	await caches.default.delete(publicUrl(env) + ANNOUNCEMENT);
}

async function image(env: Env, sha: string): Promise<Response> {
	const found = await env.FILES.get(imageKey(sha));
	if (!found) return fail(404, 'no such image');
	const type = found.httpMetadata?.contentType ?? 'application/octet-stream';
	const response = picture(await found.arrayBuffer(), type, 'public, max-age=31536000, immutable');
	response.headers.set('Cross-Origin-Resource-Policy', 'cross-origin');
	return response;
}

/** Keeps an image for an announcement, named by its own hash. The editor made it small enough. */
export async function takeImage(request: Request, env: Env): Promise<Response> {
	const sent = request.body && (await readUpTo(request.body, MAX_IMAGE_BYTES));
	if (!sent)
		return request.body ? fail(413, 'the image is too big') : fail(400, 'expected an image');
	const bytes = await sent.arrayBuffer();
	const kind = imageIn(new Uint8Array(bytes));
	if (!kind) return fail(415, 'only WebP or JPEG images');
	const { type, width, height } = kind;
	if (Math.max(width, height) > MAX_IMAGE_PX)
		return fail(422, `no side of an image may be longer than ${MAX_IMAGE_PX} pixels`);
	const sha = toHex(await crypto.subtle.digest('SHA-256', bytes))!;
	await env.FILES.put(imageKey(sha), bytes, {
		httpMetadata: { contentType: type },
		customMetadata: { width: String(width), height: String(height) }
	});
	return json({ src: imageUrl(env, sha), width, height } satisfies AnnouncementImage);
}

/** Gives every image the address and size that it is kept with. False if one was never sent. */
export async function placeImages(env: Env, blocks: readonly Block[]): Promise<boolean> {
	const found = await Promise.all(
		blocks.map(async (block) => {
			if (block.kind !== 'img') return true;
			const sha = imageAt(block.src);
			const kept = sha && (await env.FILES.head(imageKey(sha)));
			if (!sha || !kept) return false;
			const { width, height } = kept.customMetadata ?? {};
			Object.assign(block, {
				src: imageUrl(env, sha),
				width: Number(width),
				height: Number(height)
			});
			return true;
		})
	);
	return found.every(Boolean);
}
