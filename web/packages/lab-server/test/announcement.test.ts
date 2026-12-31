import { createHash } from 'node:crypto';
import { Response } from 'miniflare';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { Elsewhere } from '../dev/elsewhere.ts';
import { imageIn } from '../src/image.ts';
import {
	MAX_IMAGE_BYTES,
	type Announced,
	type AnnouncementImage,
	type OpenAnnouncement
} from '../src/protocol.ts';
import { ADMIN, EDITOR, PHONES, Server, VIEWER, WEB, accessToken } from './server.ts';

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** The start of a picture, which is all that the server reads. */
function webp(width: number, height: number, more = 0): Buffer {
	const bytes = Buffer.alloc(30 + more);
	bytes.write('RIFF', 0);
	bytes.writeUInt32LE(bytes.length - 8, 4);
	bytes.write('WEBPVP8 ', 8);
	bytes.set([0x9d, 0x01, 0x2a], 23);
	bytes.writeUInt16LE(width, 26);
	bytes.writeUInt16LE(height, 28);
	return bytes;
}

function jpeg(width: number, height: number): Buffer {
	const bytes = Buffer.alloc(40);
	bytes.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
	bytes.set([0xff, 0xc0, 0x00, 0x11, 0x08], 20);
	bytes.writeUInt16BE(height, 25);
	bytes.writeUInt16BE(width, 27);
	return bytes;
}

let others: Elsewhere;
let server: Server;
beforeEach(async () => {
	others = new Elsewhere([], []);
	server = await Server.start(others.bindings, undefined, others);
});
afterEach(() => server.stop());

/** As the server itself talks to it. */
async function registryOf({ mf }: Server) {
	const namespace = await mf.getDurableObjectNamespace('REGISTRY');
	return namespace.get(namespace.idFromName('registry')) as unknown as {
		openAnnouncement(): Promise<{ known: OpenAnnouncement | null; turn: number | null }>;
		keepAnnouncement(known: OpenAnnouncement, turn?: number, now?: number): Promise<void>;
	};
}

const URL_ = `${PHONES}/announcement`;
const open = (path = '', init: Record<string, unknown> = {}) => server.raw(URL_ + path, init);
const shown = async () => ((await (await open()).json()) as OpenAnnouncement).announcement;
/** How often Google was asked for the announcement. */
const looks = () => others.asked.filter((a) => /^GET .*remoteConfig$/.test(a)).length;

async function publish(body: Record<string, unknown>, status = 200): Promise<Announced> {
	const now = (await (
		await server.as(EDITOR, 'GET', '/lab/api/announcements')
	).json()) as Announced;
	const response = await server.as(EDITOR, 'PUT', '/lab/api/announcements', {
		version: now.version,
		to: 'everyone',
		shown: true,
		again: true,
		title: 'Hello',
		html: '<p>All fine</p>',
		...body
	});
	expect(response.status).toBe(status);
	return (await response.json()) as Announced;
}

const send = async (bytes: Uint8Array, who = EDITOR) =>
	server.raw(`${ADMIN}/lab/api/announcement-images`, {
		method: 'POST',
		headers: {
			'Cf-Access-Jwt-Assertion': await accessToken(who),
			Origin: ADMIN,
			// What it claims to be doesn't matter.
			'Content-Type': 'image/png'
		},
		body: bytes
	});

describe('what everyone may read', () => {
	test('the announcement, without anything about how it is kept', async () => {
		expect(await shown()).toBeNull();
		const { announcement } = (await publish({})).everyone;
		const response = await open('?who=ada', { headers: { Cookie: 'a=1', Origin: WEB } });
		expect(await response.json()).toEqual({
			announcement: { id: announcement!.id, title: 'Hello', html: '<p>All fine</p>' }
		});
		expect(response.headers.get('Access-Control-Allow-Origin')).toBe(WEB);
		expect(response.headers.get('Access-Control-Allow-Credentials')).toBeNull();
		expect(response.headers.get('Set-Cookie')).toBeNull();
		expect(response.headers.get('Cache-Control')).toBe('public, max-age=60');

		await publish({ shown: false });
		expect(await shown()).toBeNull();
	});

	test('no other site is let in, whatever it asks for', async () => {
		for (const Origin of ['https://evil.example', ADMIN, 'null']) {
			const { headers } = await open('', { headers: { Origin } });
			expect(headers.get('Access-Control-Allow-Origin')).toBe(WEB);
		}
	});

	test('what someone typed in Firebase is cleaned, and an older text still shows', async () => {
		const typed = (value: unknown) => {
			others.settings = {
				parameters: { admin_announcement: { defaultValue: { value: JSON.stringify(value) } } }
			};
		};
		typed({
			id: 1,
			show: 'true',
			title: 'A',
			message: 'b',
			html: '<p onclick="x">b<script>c</script></p><img src="https://evil.example/a.png" alt="a" width="1" height="1">'
		});
		expect(await shown()).toEqual({ id: '1', title: 'A', html: '<p>b</p>' });
		await server.stop();
		server = await Server.start(others.bindings, undefined, others);
		typed({ id: 2, show: true, title: 'A', message: 'b & c\n\nd' });
		expect(await shown()).toEqual({ id: '2', title: 'A', html: '<p>b &amp; c</p><p>d</p>' });
	});
});

describe('Google is not asked by every visitor', () => {
	const many = () => Promise.all(Array.from({ length: 30 }, (_, i) => open(`?${i}`)));

	test('once for all of them', async () => {
		await open();
		await many();
		expect(looks()).toBe(1);
	});

	test('nor again and again while it fails, and what was known stays', async () => {
		const { announcement } = (await publish({})).everyone;
		others.broken.set('settings', new Response('no', { status: 500 }));
		others.asked.length = 0;
		await many();
		expect((await shown())?.id).toBe(announcement!.id);
		expect(looks()).toBe(0);
	});

	test('when what is known gets old, one visitor looks, and the others wait for nothing', async () => {
		await publish({});
		const old = { announcement: { id: '7', title: 'Old', html: '<p>Old</p>' } };
		const registry = await registryOf(server);
		const hourAgo = Date.now() - 60 * 60_000;
		await registry.keepAnnouncement(old, undefined, hourAgo);
		others.broken.set('settings', new Response('no', { status: 500 }));
		others.asked.length = 0;
		await many();
		expect((await shown())?.title).toBe('Old');
		expect(looks()).toBe(1);

		// Someone still looking can't bring back what was changed here meanwhile.
		await registry.keepAnnouncement(old, undefined, hourAgo);
		const { turn } = await registry.openAnnouncement();
		expect((await registry.openAnnouncement()).turn).toBeNull();
		await registry.keepAnnouncement({ announcement: null });
		await registry.keepAnnouncement(old, turn!);
		expect((await registry.openAnnouncement()).known).toEqual({ announcement: null });
	});

	test('when nothing was ever known it says so', async () => {
		others.broken.set('token', new Response('no', { status: 500 }));
		const answers = await many();
		expect(new Set(answers.map((a) => a.status))).toEqual(new Set([503]));
		expect(await answers[0].json()).toEqual({ error: "the announcement isn't known right now" });
		expect(others.asked).toHaveLength(1);
	});

	test('the same without a key', async () => {
		await server.stop();
		server = await Server.start({}, undefined, others);
		expect((await open()).status).toBe(503);
		expect(others.asked).toEqual([]);
	});
});

describe('images', () => {
	const put = async (bytes: Uint8Array) => (await (await send(bytes)).json()) as AnnouncementImage;

	test('one that was sent can be shown, with the address and size it is kept with', async () => {
		const bytes = webp(1600, 900);
		const image = await put(bytes);
		expect(image).toEqual({ src: `${URL_}/images/${sha(bytes)}`, width: 1600, height: 900 });
		const elsewhere = `https://evil.example/announcement/images/${sha(bytes)}`;
		const { announcement } = (
			await publish({
				html: `<img src="${elsewhere}" alt="A map" width="1" height="1">`
			})
		).everyone;
		expect(announcement).toMatchObject({
			html: `<img src="${image.src}" alt="A map" width="1600" height="900">`,
			message: 'A map'
		});

		for (let i = 0; i < 2; i++) {
			const got = await server.raw(image.src);
			expect(Buffer.from(await got.arrayBuffer()).equals(bytes)).toBe(true);
			expect(Object.fromEntries(got.headers)).toMatchObject({
				'content-type': 'image/webp',
				'cache-control': 'public, max-age=31536000, immutable',
				'x-content-type-options': 'nosniff',
				'cross-origin-resource-policy': 'cross-origin'
			});
		}
	});

	test('what a file is and how big is read from the file itself', async () => {
		expect(await put(jpeg(800, 600))).toMatchObject({ width: 800, height: 600 });
		const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
		const png = Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), Buffer.alloc(50)]);
		const hidden = Buffer.concat([webp(8, 8), svg]);
		for (const wrong of [
			svg,
			png,
			hidden,
			webp(0, 8),
			webp(8, 8).subarray(0, 20),
			Buffer.alloc(90)
		])
			expect((await send(wrong)).status).toBe(415);
		expect((await send(webp(1601, 8))).status).toBe(422);
		expect((await send(webp(8, 8, MAX_IMAGE_BYTES))).status).toBe(413);
	});

	test('the other two kinds of WebP are read too, but none that moves', () => {
		const lossless = webp(0, 0);
		lossless.write('VP8L', 12);
		lossless.set([0x2f], 20);
		lossless.writeUInt32LE(799 | (599 << 14), 21);
		expect(imageIn(lossless)).toEqual({ type: 'image/webp', width: 800, height: 600 });
		const extended = webp(0, 0);
		extended.write('VP8X', 12);
		extended.set([0x10], 20);
		extended.writeUIntLE(799, 24, 3);
		extended.writeUIntLE(599, 27, 3);
		expect(imageIn(extended)).toEqual({ type: 'image/webp', width: 800, height: 600 });
		extended.set([0x12], 20);
		expect(imageIn(extended)).toBeNull();
	});

	test('only people who may announce send them', async () => {
		await server.as(VIEWER, 'GET', '/lab/api/me');
		expect((await send(webp(8, 8), VIEWER)).status).toBe(403);
		const { token } = await server.pairPhone();
		expect((await server.phone(token, 'POST', '/lab/api/announcement-images', {})).status).toBe(
			403
		);
	});

	test('one that was never sent, or has no description, is not announced', async () => {
		const missing = `${URL_}/images/${'ab'.repeat(32)}`;
		await publish({ html: `<img src="${missing}" alt="a" width="1" height="1">` }, 409);
		const { src } = await put(webp(8, 8));
		await publish({ html: `<p>a</p><img src="${src}" alt=" " width="8" height="8">` }, 400);
		expect(others.changes).toBe(41);
	});
});

describe('everything else stays closed', () => {
	test('nothing else in the bucket can be reached, whatever the address', async () => {
		const files = await server.mf.getR2Bucket('FILES');
		const secret = webp(9, 9);
		const name = sha(secret);
		const keys = [`people/${name}`, `photos/U14/${name}`, `recordings/U14/${name}.zip`, name];
		for (const key of [...keys, 'backups/U14/now.json.gz', 'announcements/notes'])
			await files.put(key, secret);
		for (const path of [
			...[name, '', '..', `../people/${name}`, `..%2Fpeople%2F${name}`, `%2e%2e/people/${name}`],
			...[
				`${name}.zip`,
				`${name}/`,
				`/${name}`,
				name.toUpperCase(),
				'notes',
				'../../people/' + name
			]
		])
			expect([path, (await open(`/images/${path}`)).status]).toEqual([path, 404]);
	});

	test('each address of the server still wants a token on the open host', async () => {
		const paths = ['me', 'profiles', 'pictures', 'people', 'tags', 'devices', 'pulls/7', 'deeds'];
		paths.push('insights/usage', 'announcements', 'U14/snapshot', 'U14/recordings', 'U14/live');
		paths.push('U14/backups', `U14/photos/${'ab'.repeat(32)}`, `pictures/${'ab'.repeat(32)}`);
		for (const path of paths) {
			expect([path, (await server.raw(`${PHONES}/lab/api/${path}`)).status]).toEqual([path, 401]);
			// The way to what is open doesn't lead on to the rest.
			expect((await open(`/../lab/api/${path}`)).status).toBe(401);
			expect((await open(`/${path}`)).status).toBe(404);
		}
		for (const [method, path] of [
			['PUT', 'announcements'],
			['POST', 'announcement-images'],
			['POST', 'support'],
			['POST', 'codes'],
			['PUT', 'people'],
			['POST', 'U14/changes'],
			['POST', 'U14/restore']
		])
			expect((await server.raw(`${PHONES}/lab/api/${path}`, { method, body: '{}' })).status).toBe(
				401
			);
	});

	test('it can only be read, and only there', async () => {
		for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS'])
			expect((await open('', { method })).status).toBe(404);
		for (const path of ['', '/']) expect((await server.raw(`${PHONES}${path}`)).status).toBe(404);
		expect((await open('/')).status).toBe(404);
		// There it is one more page, for whoever signed in.
		expect((await server.raw(`${ADMIN}/announcement`)).status).toBe(401);
		expect((await server.raw('https://other.example/announcement')).status).toBe(404);
	});
});
