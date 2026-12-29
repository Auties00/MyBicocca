import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeCaches } from '#lib/testing/fakeCaches.ts';
import { type BundleFile, joinBundle, packIndex } from './bundle.ts';
import { Handover } from './handover.ts';
import { type KeptBundle, OfflineFiles } from './offlineFiles.ts';

const CODE = '/_app/immutable/';
const bytes = (text: string) => new TextEncoder().encode(text);

/** A deploy as the host serves it. */
interface Deploy {
	version: string;
	/** The large scripts of the start, kept one by one. */
	scripts: string[];
	/** Start, pages, media. */
	bundles: KeptBundle[];
	onDemand: string[];
	files: Map<string, { body: Uint8Array<ArrayBuffer> | string; type: string }>;
}

const pageOf = (version: string, entry: string) =>
	`<html data-v="${version}"><script type="module" src="${CODE}${entry}"></script><link href="${CODE}start.css"></html>`;

function deploy(
	version: string,
	{
		entry = `app.${version}.js`,
		route = `route.${version}.js`,
		art = 'pizza',
		map = 'map1',
		shared = 'shared',
		own = true
	} = {}
): Deploy {
	const files: Deploy['files'] = new Map();
	const serve = (path: string, body: string, type = 'text/javascript') =>
		files.set(path, { body, type });
	serve('/', pageOf(version, entry), 'text/html');
	serve(CODE + entry, `start ${entry}`);
	serve(`${CODE}start.css`, 'start css', 'text/css');
	serve(`${CODE}shared.js`, shared);
	serve(CODE + route, `route ${route}`);
	serve(`${CODE}maplibre.js`, 'maplibre');
	serve('/fonts/sans.woff2', `sans ${version}`, 'font/woff2');
	serve('/assets/dish.svg', art, 'image/svg+xml');
	serve(`/map-assets/${map}/style.json`, map, 'application/json');
	serve(`/map-assets/${map}/tiles/1/1/1.pbf`, `tile ${map}`, 'application/x-protobuf');
	const bundle = (name: string, paths: string[]): KeptBundle => {
		const contents = paths.map((path): BundleFile => {
			const file = files.get(path);
			const content = bytes(String(file?.body));
			return {
				path: path.slice(1),
				type: file?.type ?? '',
				body: content,
				hash: path.startsWith(CODE)
					? undefined
					: createHash('sha256').update(content).digest('hex').slice(0, 16)
			};
		});
		const index = packIndex(contents);
		const body = joinBundle(
			index,
			contents.map((file) => file.body)
		);
		const hash = createHash('sha256').update(body).digest();
		const at = `${CODE}bundles/${name}-${hash.toString('hex').slice(0, 12)}`;
		files.set(`${at}.bundle`, { body, type: 'text/plain' });
		files.set(`${at}.json`, { body: index, type: 'text/plain' });
		return {
			url: `${at}.bundle`,
			index: `${at}.json`,
			size: body.length,
			integrity: `sha256-${hash.toString('base64')}`,
			first: name === 'start',
			inMemory: name !== 'media'
		};
	};
	return {
		version,
		scripts: own ? [CODE + entry] : [],
		bundles: [
			bundle('start', [...(own ? [] : [CODE + entry]), '/fonts/sans.woff2', `${CODE}start.css`]),
			bundle('pages', [`${CODE}shared.js`, CODE + route]),
			bundle('media', ['/assets/dish.svg', `/map-assets/${map}/style.json`])
		],
		onDemand: [`${CODE}maplibre.js`],
		files
	};
}

/** A browser with its caches, and a host that a newer deploy replaces. */
class World {
	caches = new FakeCaches();
	host?: Deploy;
	fetched: string[] = [];
	/** Those of them asked for past the browser's own cache. */
	reloaded: string[] = [];
	replacing = false;
	room?: number;
	/** Cuts the next answer for a path in half. */
	damage = new Set<string>();
	/** What the next request gets, in place of the host's answer. */
	answer?: Response;
	/** A path whose answer never comes. */
	hang?: string;
	/** Aborted: a newer version waits. */
	newer = new AbortController();
	/** The worker's own, where the browser shows it nothing of its registration (Firefox 115 and 125). */
	handover?: Handover;

	fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		const path = input instanceof Request ? new URL(input.url).pathname : String(input);
		if (!this.host) throw new TypeError('Failed to fetch');
		this.fetched.push(path);
		if (init?.cache === 'reload') this.reloaded.push(path);
		init?.signal?.throwIfAborted();
		const { answer } = this;
		this.answer = undefined;
		if (answer) return answer;
		if (path === this.hang)
			return new Promise((_, refuse) =>
				init?.signal?.addEventListener('abort', () => refuse(init.signal?.reason))
			);
		// As the host does for what it lacks: the app's page.
		const { body, type } = this.host.files.get(path) ?? {
			body: this.host.files.get('/')?.body ?? '',
			type: 'text/html'
		};
		let content = typeof body === 'string' ? bytes(body) : body;
		if (this.damage.delete(path)) content = content.slice(0, content.length / 2);
		if (init?.integrity) {
			const hash = createHash('sha256').update(content).digest('base64');
			if (init.integrity !== `sha256-${hash}`) throw new TypeError('Failed integrity');
		}
		return new Response(content, { headers: { 'Content-Type': type } });
	};

	/** A worker as it starts: nothing remembered but what the caches hold. */
	worker(of: Deploy): OfflineFiles {
		return new OfflineFiles(
			{
				...of,
				base: '/',
				codeRoot: CODE,
				tileRoot: `/map-assets/${[...of.files.keys()].join().match(/map-assets\/(\w+)/)?.[1]}/tiles/`
			},
			{
				caches: this.caches.asCacheStorage(),
				fetch: this.fetch,
				room: async () => this.room,
				replacing: () => this.handover?.newer ?? this.replacing,
				stop: this.handover?.signal ?? this.newer.signal
			}
		);
	}

	/** Today's worker before the bundles: a file an entry, in `shell-…`, `code` and `map`. */
	seedLegacy(of: Deploy): void {
		const text = (path: string) => String(of.files.get(path)?.body);
		const pick = (test: RegExp) =>
			Object.fromEntries(
				[...of.files.keys()].filter((path) => test.test(path)).map((path) => [path, text(path)])
			);
		this.caches.seed(`shell-${of.version}`, pick(/^\/$|^\/(fonts|assets)\//));
		this.caches.seed('code', pick(/^\/_app\/immutable\/[^/]+$/));
		this.caches.seed('map', pick(/^\/map-assets\//));
	}
}

const later = () => undefined;
const alone = async () => true;
const crowded = async () => false;
const ask = (path: string) => new Request(`https://app.test${path}`);

let world: World;
beforeEach(() => (world = new World()));

/** What opens offline: the version of the page given, and which of the files it needs are there. */
async function offline(worker: OfflineFiles, of: Deploy) {
	const host = world.host;
	world.host = undefined;
	const text = async (answer: Promise<Response | undefined>) =>
		(await answer.catch(() => undefined))?.text();
	const page = await text(worker.page());
	const missing: string[] = [];
	for (const [path, { body }] of of.files) {
		if (typeof body !== 'string' || path === '/' || /tiles|maplibre/.test(path)) continue;
		const request = ask(path);
		const answer = path.startsWith(CODE)
			? worker.code(request, later)
			: path.startsWith('/map-assets/')
				? worker.map(request, later)
				: worker.static(request);
		// A font keeps its name across versions: any version's will do.
		const found = await text(answer);
		if (found !== body && !(path.startsWith('/fonts/') && found)) missing.push(path);
	}
	world.host = host;
	return { page: /data-v="(\w+)"/.exec(page ?? '')?.[1], missing };
}

async function installed(of: Deploy, fill = true) {
	world.host = of;
	const worker = world.worker(of);
	await worker.install();
	if (fill) expect(await worker.fill(alone)).toBe(true);
	return worker;
}

describe('a first visit', () => {
	const v1 = deploy('v1');

	it('installs only what the app starts from', async () => {
		const worker = await installed(v1, false);
		expect(world.caches.paths('start-v1')).toEqual(['/', ...v1.scripts]);
		expect(world.caches.paths('bundles')).toEqual([v1.bundles[0].url]);
		expect(await offline(worker, v1)).toEqual({
			page: 'v1',
			missing: [
				`${CODE}shared.js`,
				`${CODE}route.v1.js`,
				'/assets/dish.svg',
				'/map-assets/map1/style.json'
			]
		});
	});

	it('then has the whole app, in one entry a bundle', async () => {
		const worker = await installed(v1, false);
		const before = world.caches.writes;
		await worker.fill(alone);
		expect(world.caches.writes - before).toBe(3);
		expect(await offline(worker, v1)).toEqual({ page: 'v1', missing: [] });
		// Also after the browser restarted the worker.
		expect(await offline(world.worker(v1), v1)).toEqual({ page: 'v1', missing: [] });
	});

	it('asked again with everything there, fetches nothing', async () => {
		await installed(v1);
		world.fetched = [];
		expect(await world.worker(v1).fill(alone)).toBe(true);
		expect(world.fetched).toEqual([]);
	});

	it('asked twice at once, fetches once', async () => {
		const worker = await installed(v1, false);
		world.fetched = [];
		await Promise.all([worker.fill(alone), worker.fill(alone)]);
		expect(world.fetched).toEqual(v1.bundles.slice(1).map(({ url }) => url));
	});

	it('answers a file with its type', async () => {
		const worker = await installed(v1);
		const code = await worker.code(ask(`${CODE}route.v1.js`), later);
		const art = await worker.static(ask('/assets/dish.svg'));
		expect(code.headers.get('Content-Type')).toBe('text/javascript');
		expect(art.headers.get('Content-Type')).toBe('image/svg+xml');
		// Only a name that carries a hash may be taken from the browser's memory unasked.
		expect(code.headers.get('Cache-Control')).toContain('immutable');
		expect(art.headers.get('Cache-Control')).toBe('no-cache');
	});

	it('refuses a page of another deploy, which names code it does not have', async () => {
		world.host = { ...v1, files: new Map(v1.files).set('/', deploy('v2').files.get('/')!) };
		await expect(world.worker(v1).install()).rejects.toThrow('app.v2.js');
		expect(world.caches.paths('start-v1')).not.toContain('/');
	});

	it('refuses the page sent in place of a missing file', async () => {
		const files = new Map(v1.files);
		files.delete(v1.bundles[0].url);
		files.delete(`${CODE}start.css`);
		world.host = { ...v1, files };
		await expect(world.worker(v1).install()).rejects.toThrow();
		expect(world.caches.paths('bundles')).toEqual([]);
	});

	it('asks past the browser’s cache for a file it has the page in place of', async () => {
		world.host = v1;
		world.answer = new Response('<html>', { headers: { 'Content-Type': 'text/html' } });
		await world.worker(v1).install();
		expect(world.fetched.filter((path) => path === v1.scripts[0])).toHaveLength(2);
		expect(world.reloaded).toEqual([v1.scripts[0]]);
		expect(await (await world.caches.match(v1.scripts[0]))?.text()).toBe('start app.v1.js');
	});

	it('does so too for code no bundle holds, and gives and keeps the code', async () => {
		const worker = await installed(v1);
		world.answer = new Response('<html>', { headers: { 'Content-Type': 'text/html' } });
		const answer = await worker.code(ask(`${CODE}maplibre.js`), later);
		expect(await answer.text()).toBe('maplibre');
		expect(world.reloaded).toEqual([`${CODE}maplibre.js`]);
		await expect.poll(() => world.caches.paths('on-demand')).toEqual([`${CODE}maplibre.js`]);
	});

	it('keeps nothing of a file cut on the way', async () => {
		const worker = await installed(v1);
		const cut = new ReadableStream({
			start(body) {
				body.enqueue(bytes('mapl'));
				body.error(new TypeError('Cut'));
			}
		});
		world.answer = new Response(cut, { headers: { 'Content-Type': 'text/javascript' } });
		const kept: Promise<unknown>[] = [];
		await worker.code(ask(`${CODE}maplibre.js`), (work) => kept.push(work));
		await Promise.all(kept);
		expect(world.caches.paths('on-demand')).toEqual([]);
	});

	it('keeps code no bundle holds from its first use, and never a page as code', async () => {
		const worker = await installed(v1);
		await worker.code(ask(`${CODE}maplibre.js`), (work) => void work);
		await worker.code(ask(`${CODE}gone.js`), (work) => void work);
		await expect.poll(() => world.caches.paths('on-demand')).toEqual([`${CODE}maplibre.js`]);
	});
});

describe('a bundle that does not arrive whole', () => {
	const v1 = deploy('v1');

	it('interrupted, leaves the files to the network and goes on from there when asked again', async () => {
		const worker = await installed(v1, false);
		const [start, pages, media] = v1.bundles.map(({ url }) => url);
		world.host = undefined;
		await expect(worker.fill(alone)).rejects.toThrow();
		// The code arrives, the media does not (twice: the second attempt goes past the browser's cache).
		const files = new Map(v1.files);
		files.delete(media);
		world.host = { ...v1, files };
		await expect(world.worker(v1).fill(alone)).rejects.toThrow('integrity');
		expect(world.caches.paths('bundles')).toEqual([pages, start].sort());
		world.host = v1;
		expect(await (await world.worker(v1).static(ask('/assets/dish.svg'))).text()).toBe('pizza');
		world.fetched = [];
		const restarted = world.worker(v1);
		expect(await restarted.fill(alone)).toBe(true);
		expect(world.fetched).toEqual([media]);
		expect(await offline(restarted, v1)).toEqual({ page: 'v1', missing: [] });
	});

	it('cut short on the way, is fetched again and never kept', async () => {
		const worker = await installed(v1, false);
		world.damage.add(v1.bundles[1].url);
		expect(await worker.fill(alone)).toBe(true);
		expect(await offline(worker, v1)).toEqual({ page: 'v1', missing: [] });
	});

	it('damaged where it is kept, falls back to the network and is fetched again', async () => {
		await installed(v1);
		const { url } = v1.bundles[1];
		world.caches.seed('bundles', { [url]: 'MBB1 half a bundle' });
		const worker = world.worker(v1);
		const route = await worker.code(ask(`${CODE}route.v1.js`), later);
		expect(await route.text()).toBe('route route.v1.js');
		expect(world.caches.paths('bundles')).not.toContain(url);
		expect(await worker.fill(alone)).toBe(true);
		expect(await offline(worker, v1)).toEqual({ page: 'v1', missing: [] });
	});
});

describe('storage that fails', () => {
	const v1 = deploy('v1');

	it('without room, does not fetch the bundles, and the network answers', async () => {
		const worker = await installed(v1, false);
		world.room = 10;
		world.fetched = [];
		await expect(worker.fill(alone)).rejects.toThrow('No room');
		expect(world.fetched).toEqual([]);
		expect(await (await worker.code(ask(`${CODE}shared.js`), later)).text()).toBe('shared');
	});

	it('with writes refused, still answers from the network, and keeps the older version', async () => {
		await installed(v1);
		const v2 = deploy('v2');
		world.host = v2;
		const worker = world.worker(v2);
		await worker.install();
		world.caches.full = new DOMException('full', 'QuotaExceededError');
		await expect(worker.fill(alone)).rejects.toThrow('full');
		expect(await (await worker.code(ask(`${CODE}route.v2.js`), later)).text()).toBe(
			'route route.v2.js'
		);
		expect(await offline(worker, v1)).toEqual({ page: 'v1', missing: [] });
	});
});

describe('an update', () => {
	const v1 = deploy('v1');
	const v2 = deploy('v2');

	it('while it waits, leaves the older version whole, then has everything as it takes over', async () => {
		const old = await installed(v1);
		world.replacing = true;
		const next = await installed(v2);
		expect(await offline(old, v1)).toEqual({ page: 'v1', missing: [] });
		world.replacing = false;
		expect(await offline(next, v2)).toEqual({ page: 'v2', missing: [] });
	});

	it('stops its own download once a newer version waits, and leaves what was whole', async () => {
		await installed(v1);
		const next = await installed(v2, false);
		world.hang = v2.bundles[1].url;
		const filling = next.fill(alone);
		await vi.waitFor(() => expect(world.fetched).toContain(world.hang));
		world.newer.abort();
		await expect(filling).rejects.toThrow();
		const asked = world.fetched.length;
		expect(await next.fill(alone)).toBe(false);
		expect(world.fetched).toHaveLength(asked);
		expect(await offline(next, v1)).toEqual({ page: 'v1', missing: [] });
	});

	it('taking over before its bundles are here, opens the older version offline', async () => {
		await installed(v1);
		const next = await installed(v2, false);
		expect(await offline(next, v1)).toEqual({ page: 'v1', missing: [] });
		// Asked, but the connection drops: still so.
		world.host = undefined;
		await expect(next.fill(alone)).rejects.toThrow();
		expect(await offline(next, v1)).toEqual({ page: 'v1', missing: [] });
		world.host = v2;
		await next.fill(alone);
		expect(await offline(next, v2)).toEqual({ page: 'v2', missing: [] });
	});

	it('keeps the older version’s files while a page of it is open, and drops them after', async () => {
		await installed(v1);
		const next = await installed(v2, false);
		await next.fill(crowded);
		expect(await offline(next, v1)).toEqual({ page: 'v2', missing: [] });
		await next.fill(alone);
		expect(world.caches.paths('bundles')).toEqual(v2.bundles.map(({ url }) => url).sort());
		expect((await world.caches.keys()).filter((name) => name.startsWith('start-'))).toEqual([
			'start-v2'
		]);
	});

	it('is not complete with a bundle gone since it was opened, and keeps the older version', async () => {
		await installed(v1);
		const v3 = deploy('v3', { art: 'pasta' });
		const next = await installed(v3, false);
		await next.fill(crowded);
		world.caches.stores.get('bundles')!.delete(v3.bundles[2].url);
		expect(await next.fill(alone)).toBe(false);
		expect(await offline(next, v1)).toEqual({ page: 'v1', missing: [] });
		expect(await next.fill(alone)).toBe(true);
		expect(await offline(next, v3)).toEqual({ page: 'v3', missing: [] });
	});

	it('gives the older version’s page its own pictures, whatever other versions left', async () => {
		await installed(deploy('v0', { art: 'pasta' }));
		await installed(v1, false).then((worker) => worker.fill(crowded));
		const next = await installed(deploy('v3', { art: 'risotto' }), false);
		// As left by a version never completed: its bundle was kept, and comes first.
		const bundles = world.caches.stores.get('bundles')!;
		expect([...bundles.keys()].some((url) => url.includes('media'))).toBe(true);
		expect(await offline(next, v1)).toEqual({ page: 'v1', missing: [] });
	});

	it('fetches the media again only when it changed', async () => {
		await installed(v1);
		world.fetched = [];
		await installed(v2);
		expect(world.fetched).not.toContain(v2.bundles[2].url);
		const v3 = deploy('v3', { art: 'pasta' });
		const worker = await installed(v3);
		expect(world.fetched).toContain(v3.bundles[2].url);
		expect(await (await worker.static(ask('/assets/dish.svg'))).text()).toBe('pasta');
	});

	it('reuses the start files that did not change', async () => {
		await installed(v1);
		world.fetched = [];
		await installed(deploy('v1b', { entry: 'app.v1.js' }));
		expect(world.fetched).not.toContain(`${CODE}app.v1.js`);
	});

	it('never keeps more than itself and the last complete version', async () => {
		await installed(v1);
		await installed(v2, false);
		const v3 = deploy('v3');
		const worker = await installed(v3, false);
		world.room = 0;
		await expect(worker.fill(alone)).rejects.toThrow('No room');
		expect(await world.caches.keys()).not.toContain('start-v2');
		expect(await offline(worker, v1)).toEqual({ page: 'v1', missing: [] });
	});

	it('touches nothing of a newer version on its way', async () => {
		const worker = await installed(v1);
		world.host = v2;
		await world.worker(v2).install();
		world.replacing = true;
		await worker.fill(alone);
		expect(world.caches.paths('start-v2')).toEqual(['/', ...v2.scripts]);
	});

	it('touches nothing of a newer version that said it is installed, where the browser does not', async () => {
		const handover = (world.handover = new Handover('v1', () => undefined, vi.fn()));
		handover.inCharge = true;
		const worker = await installed(v1);
		world.host = v2;
		await world.worker(v2).install();
		handover.installed('v2');
		await worker.fill(alone);
		expect(world.caches.paths('start-v2')).toEqual(['/', ...v2.scripts]);
	});

	it('told so falsely, opens as before, and has the whole app once started again', async () => {
		const handover = (world.handover = new Handover('v1', () => undefined, vi.fn()));
		handover.inCharge = true;
		const worker = await installed(v1, false);
		world.hang = v1.bundles[1].url;
		const filling = handover.hold(worker.fill(alone));
		await vi.waitFor(() => expect(world.fetched).toContain(world.hang));
		handover.installed('v0');
		handover.installed('v0');
		await filling;
		world.hang = undefined;
		const code = await worker.code(ask(`${CODE}shared.js`), later);
		expect(await code.text()).toBe(v1.files.get(`${CODE}shared.js`)?.body);

		world.handover = new Handover('v1', () => undefined, vi.fn());
		const again = world.worker(v1);
		expect(await again.fill(alone)).toBe(true);
		expect(await offline(again, v1)).toEqual({ page: 'v1', missing: [] });
	});

	it('serves an open page of the newer version from its bundles', async () => {
		const old = await installed(v1);
		await old.code(ask(`${CODE}shared.js`), later);
		world.replacing = true;
		await installed(v2);
		world.host = undefined;
		expect(await (await old.code(ask(`${CODE}route.v2.js`), later)).text()).toBe(
			'route route.v2.js'
		);
	});
});

describe('an update that changes few files', () => {
	// As in the app, the code that stays is far larger than what a request costs.
	const shared = 'shared '.repeat(20_000);
	const v1 = deploy('v1', { shared });
	const v2 = deploy('v2', { shared });
	const pages = v2.bundles[1];
	const route = `${CODE}route.v2.js`;

	/** The update with this host, from its page on; what it fetched of the pages' code. */
	async function update(files: Deploy['files'] = v2.files) {
		await installed(v1);
		const worker = await installed(v2, false);
		world.host = { ...v2, files };
		world.fetched = [];
		await worker.fill(alone);
		return { worker, fetched: world.fetched };
	}

	it('fetches those alone, and keeps the bundle the build made', async () => {
		const { worker, fetched } = await update();
		expect(fetched).toEqual([pages.index, route]);
		const kept = await (await world.caches.match(pages.url))?.arrayBuffer();
		expect(new Uint8Array(kept!)).toEqual(new Uint8Array(v2.files.get(pages.url)!.body as never));
		expect(await offline(worker, v2)).toEqual({ page: 'v2', missing: [] });
	});

	it('takes the start’s files one by one, which the page has just loaded', async () => {
		await installed(v1, false);
		const [start] = v1.bundles;
		expect(world.fetched).toContain(`${CODE}app.v1.js`);
		expect(world.fetched).not.toContain(start.url);
	});

	it('fetches the whole bundle, once, when a file or the index is not what it should be', async () => {
		const page = v2.files.get('/')!;
		for (const [path, body] of [
			[route, 'route route.vX.js'],
			[route, 'short'],
			[route, page],
			[pages.index, '[["shared.js"]]'],
			[pages.index, page]
		] as const) {
			world = new World();
			const wrong = typeof body === 'string' ? { body, type: 'text/javascript' } : body;
			const { worker, fetched } = await update(new Map(v2.files).set(path, wrong));
			expect(fetched.filter((url) => url === pages.url)).toHaveLength(1);
			world.host = v2;
			expect(await offline(worker, v2)).toEqual({ page: 'v2', missing: [] });
		}
	});

	it('fetches the whole bundle when the kept one is damaged inside', async () => {
		await installed(v1);
		const old = world.caches.stores.get('bundles')!.get(v1.bundles[1].url)!;
		const body = new Uint8Array(await old.body.arrayBuffer());
		body[body.length - 100] ^= 1;
		old.body = new Blob([body]);
		// In the file the new version shares, whose length is still right.
		expect(new TextDecoder().decode(body)).not.toContain(shared);
		world.fetched = [];
		const worker = await installed(v2);
		expect(world.fetched).toContain(pages.url);
		expect(await offline(worker, v2)).toEqual({ page: 'v2', missing: [] });
	});

	it('interrupted, keeps nothing half done and the older version whole', async () => {
		await installed(v1);
		const worker = await installed(v2, false);
		const files = new Map(v2.files);
		files.delete(route);
		files.delete(pages.url);
		world.host = { ...v2, files };
		await expect(worker.fill(alone)).rejects.toThrow();
		expect(world.caches.paths('bundles')).not.toContain(pages.url);
		expect(await offline(worker, v1)).toEqual({ page: 'v1', missing: [] });
		world.host = v2;
		const restarted = world.worker(v2);
		expect(await restarted.fill(alone)).toBe(true);
		expect(await offline(restarted, v2)).toEqual({ page: 'v2', missing: [] });
	});

	it.each([true, false])(
		'takes a script that changed sides from where it was kept (as an entry: %s)',
		async (own) => {
			const entry = 'app.same.js';
			await installed(deploy('v1', { shared, entry, own }));
			const next = deploy('v2', { shared, entry, own: !own });
			world.fetched = [];
			const worker = await installed(next);
			expect(world.fetched).not.toContain(CODE + entry);
			expect(world.fetched).not.toContain(next.bundles[0].url);
			expect(await offline(worker, next)).toEqual({ page: 'v2', missing: [] });
		}
	);

	it('fetches again a script kept one by one that went missing', async () => {
		await installed(v1);
		world.caches.stores.get('start-v1')!.delete(v1.scripts[0]);
		const worker = world.worker(v1);
		expect(await worker.fill(alone)).toBe(true);
		expect(await offline(worker, v1)).toEqual({ page: 'v1', missing: [] });
	});

	it('opens the older version while a script of the new one is missing', async () => {
		await installed(v1);
		world.replacing = true;
		const worker = await installed(v2);
		world.caches.stores.get('start-v2')!.delete(v2.scripts[0]);
		expect(await offline(worker, v1)).toEqual({ page: 'v1', missing: [] });
	});

	it('leaves alone a bundle in a format it does not know', async () => {
		const worker = await installed(v1);
		const url = `${CODE}bundles/pages-later.bundle`;
		await (await world.caches.open('bundles')).put(url, new Response('MBB2 of a later version'));
		await worker.code(ask(`${CODE}gone.js`), later);
		expect(world.caches.paths('bundles')).toContain(url);
	});
});

describe('a student who has the caches of before the bundles', () => {
	const legacy = deploy('v0', { map: 'map0' });
	const v1 = deploy('v1');

	it('opens the version kept there offline until the new one is complete', async () => {
		world.seedLegacy(legacy);
		const worker = await installed(v1, false);
		expect(await offline(worker, legacy)).toEqual({ page: 'v0', missing: [] });
		world.host = undefined;
		await expect(worker.fill(alone)).rejects.toThrow();
		expect(await offline(worker, legacy)).toEqual({ page: 'v0', missing: [] });
	});

	it('then has the new one, with what was kept on demand and none of the old entries', async () => {
		world.seedLegacy(legacy);
		const worker = await installed(v1);
		expect(await offline(worker, v1)).toEqual({ page: 'v1', missing: [] });
		expect((await world.caches.keys()).sort()).toEqual(['bundles', 'map', 'on-demand', 'start-v1']);
		expect(world.caches.paths('on-demand')).toEqual([`${CODE}maplibre.js`]);
		expect(world.caches.paths('map')).toEqual([]);
	});

	it('keeps the tiles of a map that did not change', async () => {
		world.seedLegacy(deploy('v0'));
		await installed(v1);
		expect(world.caches.paths('map')).toEqual(['/map-assets/map1/tiles/1/1/1.pbf']);
	});

	it('still opens it when that version’s worker kept some of the new code too', async () => {
		world.seedLegacy(legacy);
		const legacyCode = await world.caches.open('code');
		for (const path of [`${CODE}app.v1.js`, `${CODE}start.css`])
			await legacyCode.put(path, new Response('kept while the new page ran'));
		const worker = await installed(v1, false);
		expect(await offline(worker, legacy)).toEqual({ page: 'v0', missing: [] });
	});

	it('is not given a page whose code is no longer all there', async () => {
		world.seedLegacy(legacy);
		world.caches.stores.get('code')?.delete(`${CODE}app.v0.js`);
		const worker = await installed(v1, false);
		expect((await offline(worker, legacy)).page).toBe('v1');
	});

	it('can go back to the version before the bundles, and forward again', async () => {
		await installed(v1);
		// What that version's worker leaves: its own caches alone.
		for (const name of await world.caches.keys()) await world.caches.delete(name);
		world.seedLegacy(legacy);
		expect(await offline(await installed(v1), v1)).toEqual({ page: 'v1', missing: [] });
	});
});
