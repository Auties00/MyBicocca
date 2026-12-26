import { assemble, isCheaper, isWhole, missingFrom } from './assemble.ts';
import { type Bundle, openBundle, parseIndex, UnknownFormat } from './bundle.ts';

/*
 * The files the service worker keeps, and which of them answers a request.
 *
 * They arrive in two steps. Installing saves what the app starts from: the page and the large
 * scripts in a cache per version, and the other files as one bundle. Once the app is idle, `fill`
 * fetches everything else as bundles too, and then marks the version complete: from there on the
 * whole app opens offline. After an update a bundle is put together from the older ones and the files
 * that changed, where that costs less.
 *
 * Until its own version is complete, a worker answers offline with the page of the last complete
 * one, whose files stay until then: the page given is never one whose code is missing while another
 * could be given. Files with a hash in their name are right in whichever version's cache they are.
 */

/**
 * Each version's page, the scripts it keeps one by one, and the mark that it is complete, in a cache
 * named after the version.
 */
const SHELL = 'start-';
/** The bundles, by their hashed address: versions that share one keep it once. */
const BUNDLES = 'bundles';
/** Code no bundle holds (MapLibre, PDF.js...), from its first use on. */
const ON_DEMAND = 'on-demand';
/** Map tiles, from the first time the map draws them. */
const MAP = 'map';
/**
 * Where versions before the bundles kept their page and static files, and all their code, a file an
 * entry. Such a version counts as complete while the code its page starts from is still here.
 */
const LEGACY_SHELL = 'shell-';
const LEGACY_CODE = 'code';

export interface KeptBundle {
	url: string;
	/** Where its index is on its own. */
	index: string;
	size: number;
	/** Whether the app starts from its files: it is saved as the worker installs. */
	first: boolean;
	/** Whether to hold it in memory while the worker runs. */
	inMemory: boolean;
	/** Its SHA-256 as `fetch` checks it: a file cut short, or a page sent in its place, is refused. */
	integrity: string;
}

/** What a version keeps. Every path is absolute, as in a request's address. */
export interface OfflinePlan {
	version: string;
	/** The app's base path, ending in a slash: the page's own address. */
	base: string;
	/** The folder of the files named by their content. */
	codeRoot: string;
	/** This version's map tiles. */
	tileRoot: string;
	/**
	 * The large scripts the app starts from, each an entry of its own: Chromium keeps the compiled code
	 * of a script saved while the worker installs, and none of one cut out of a bundle.
	 */
	scripts: readonly string[];
	bundles: readonly KeptBundle[];
	/** The build's files that are in no bundle: kept from their first use. */
	onDemand: readonly string[];
}

export interface OfflineBrowser {
	caches: CacheStorage;
	fetch: typeof fetch;
	/** The bytes the browser still lets the site store, where it says. */
	room(): Promise<number | undefined>;
	/** Whether another version of the worker is installing or waiting: its files are not to be touched. */
	replacing(): boolean;
	/** Aborted once a newer version waits to take over: what is downloaded to be kept is of no use then. */
	stop: AbortSignal;
}

/** Keeps the worker running until the work given is done (`event.waitUntil`). */
type Later = (work: Promise<unknown>) => void;

const pathOf = (request: Request) => new URL(request.url).pathname;
const isPage = (response: Response) =>
	!!response.headers.get('Content-Type')?.includes('text/html');

export class OfflineFiles {
	readonly #plan: OfflinePlan;
	readonly #browser: OfflineBrowser;
	readonly #caches: CacheStorage;
	readonly #shell: string;
	readonly #mark: string;
	/** The bundles opened so far, null for one missing or not whole: each index is read once. */
	readonly #opened = new Map<string, Promise<Bundle | null>>();
	#filling?: Promise<boolean>;

	constructor(plan: OfflinePlan, browser: OfflineBrowser) {
		this.#plan = plan;
		this.#browser = browser;
		this.#caches = browser.caches;
		this.#shell = SHELL + plan.version;
		this.#mark = `${plan.base}_app/kept-offline`;
	}

	/**
	 * Saves what the app starts from, short of what is there already. The page goes last, and only if
	 * all the code it names is kept: during a deploy the host may answer with another version's.
	 */
	async install(): Promise<void> {
		const { base, scripts, bundles } = this.#plan;
		const cache = await this.#caches.open(this.#shell);
		await Promise.all([
			...scripts.map(async (path) => {
				if (!(await cache.match(path))) await cache.put(path, await this.#script(path));
			}),
			...bundles.filter(({ first }) => first).map((bundle) => this.#keepBundle(bundle))
		]);
		if (await cache.match(base)) return;
		const page = await this.#download(base);
		for (const path of this.#codeOf(await page.clone().text()))
			if (!scripts.includes(path) && !(await this.#ownBundle(path)))
				throw new Error(`The page belongs to another version: it names ${path}`);
		await cache.put(base, page);
	}

	/**
	 * Fetches what is still missing for the whole app to open offline; true once it is all there. To be
	 * asked at every start: a worker stopped midway goes on from the last whole file, and what the
	 * browser dropped or damaged is fetched again. `alone`: whether no page of another version is
	 * open, so that the files kept for older ones can go.
	 */
	fill(alone: () => Promise<boolean>): Promise<boolean> {
		this.#filling ??= this.#fill(alone).finally(() => (this.#filling = undefined));
		return this.#filling;
	}

	async #fill(alone: () => Promise<boolean>): Promise<boolean> {
		if (this.#browser.stop.aborted) return false;
		// First, for the room it gives.
		await this.#tidy(false).catch(() => undefined);
		await this.install();
		for (const bundle of this.#plan.bundles) await this.#keepBundle(bundle);
		const { scripts, bundles } = this.#plan;
		const needed = [...bundles.map(({ url }) => url), ...scripts];
		const shell = await this.#caches.open(this.#shell);
		await shell.put(this.#mark, new Response(JSON.stringify(needed)));
		// A bundle opened before may be gone from the caches since: the older version is still needed then.
		if (!(await this.#isComplete(this.#shell))) {
			this.#opened.clear();
			return false;
		}
		if (await alone()) await this.#tidy(true).catch(() => undefined);
		return true;
	}

	/**
	 * The page to open offline: this version's once complete, else the last complete one's. So the older
	 * version may run after this one has already stored data (see VERSION in data/idb.ts).
	 */
	async page(): Promise<Response | undefined> {
		const { base } = this.#plan;
		const cacheName = (await this.#isComplete(this.#shell))
			? this.#shell
			: ((await this.#lastComplete()) ?? this.#shell);
		return (await this.#caches.match(base, { cacheName })) ?? (await this.#caches.match(base));
	}

	/** A file of the build: its own entry, from a bundle, or the network, after which it is kept. */
	async code(request: Request, later: Later): Promise<Response> {
		const path = pathOf(request);
		return (
			(this.#plan.scripts.includes(path)
				? await this.#caches.match(path, { cacheName: this.#shell })
				: await this.#fromOwn(path)) ??
			(await this.#caches.match(path)) ??
			(await this.#fromAny(path)) ??
			(await this.#keepFirst(request, ON_DEMAND, later))
		);
	}

	/** A file of the map: tiles are kept as they are drawn, the rest is in a bundle. */
	async map(request: Request, later: Later): Promise<Response> {
		const path = pathOf(request);
		const tile = path.startsWith(this.#plan.tileRoot);
		return (
			(tile ? undefined : await this.#fromOwn(path)) ??
			(await this.#caches.match(path, { cacheName: MAP })) ??
			(tile ? undefined : await this.#fromAny(path)) ??
			(await this.#keepFirst(request, MAP, later))
		);
	}

	/**
	 * A static file, whose name says nothing of its content: this version's copy, then the network, and
	 * only without one an older version's, first of all the one whose page opens offline. That page may
	 * still get this version's copy, of a file in a bundle this one already has: a font the app starts
	 * from, or a picture that changed and changed back.
	 */
	async static(request: Request): Promise<Response> {
		const path = pathOf(request);
		const kept = await this.#fromOwn(path);
		if (kept) return kept;
		try {
			return await this.#browser.fetch(request);
		} catch (error) {
			const older =
				(await this.#fromLastComplete(path)) ??
				(await this.#caches.match(path)) ??
				(await this.#fromAny(path));
			if (older) return older;
			throw error;
		}
	}

	async #keepFirst(request: Request, cacheName: string, later: Later): Promise<Response> {
		const response = await this.#fetchFile(request);
		// A host answering a missing file with the app's page must not have it kept as the file.
		if (response.status === 200 && !isPage(response)) {
			const copy = response.clone();
			later(
				this.#caches
					.open(cacheName)
					.then((cache) => cache.put(pathOf(request), copy))
					.catch(() => undefined)
			);
		}
		return response;
	}

	/**
	 * Code an older version kept under the same name is the same code, as an entry of its own or in a
	 * bundle.
	 */
	async #script(path: string): Promise<Response> {
		return (await this.#caches.match(path)) ?? (await this.#fromAny(path)) ?? this.#download(path);
	}

	async #download(path: string): Promise<Response> {
		const init = { signal: this.#browser.stop };
		if (path === this.#plan.base) return this.#checked(path, await this.#browser.fetch(path, init));
		const response = this.#checked(path, await this.#fetchFile(path, init));
		if (isPage(response)) throw new Error(`${path} answered with a page`);
		return response;
	}

	#checked(path: string, response: Response): Response {
		if (!response.ok) throw new Error(`${path} answered ${response.status}`);
		return response;
	}

	/**
	 * The host sends the app's page in place of a file it lacks, to be kept for a year like the file: a
	 * browser that asked during a deploy, or before a rollback, has it still. So a page is asked for
	 * once more, past the browser's own cache.
	 */
	async #fetchFile(file: RequestInfo, init?: RequestInit): Promise<Response> {
		const response = await this.#browser.fetch(file, init);
		return isPage(response) ? this.#browser.fetch(file, { ...init, cache: 'reload' }) : response;
	}

	/** Fetches a bundle, or what is missing of it, unless it is here and whole. */
	async #keepBundle(bundle: KeptBundle): Promise<void> {
		const { url, size } = bundle;
		if (await this.#open(url)) return;
		const room = await this.#browser.room();
		if (room !== undefined && room < size) throw new Error(`No room for ${url}`);
		// Whatever goes wrong with the parts, the whole one is still to be had.
		const whole =
			(await this.#fromParts(bundle).catch(() => undefined)) ?? (await this.#fetchWhole(bundle));
		await (await this.#caches.open(BUNDLES)).put(url, whole);
		this.#opened.delete(url);
		if (!(await this.#open(url))) throw new Error(`${url} was not kept whole`);
	}

	async #fetchWhole({ url, integrity }: KeptBundle): Promise<Response> {
		const get = async (cache: RequestCache) => {
			const response = await this.#browser.fetch(url, {
				integrity,
				cache,
				signal: this.#browser.stop
			});
			if (!response.ok) throw new Error(`${url} answered ${response.status}`);
			return response;
		};
		// The browser's own cache may hold a damaged copy: then once more, past it.
		return get('default').catch(() => get('reload'));
	}

	/**
	 * The bundle put together from those kept and the files they lack, or undefined when that would
	 * cost more than the whole one. The files the app starts from are always taken one by one: the
	 * page that is open has just loaded them, so most come from the browser's own cache.
	 */
	async #fromParts({ url, index, first, integrity }: KeptBundle): Promise<Response | undefined> {
		const cache = await this.#caches.open(BUNDLES);
		const others = (await cache.keys()).map(pathOf).filter((other) => other !== url);
		const own = new Set(this.#plan.bundles.map((bundle) => bundle.url));
		if (!first && others.every((other) => own.has(other))) return undefined;

		const bytes = async (path: string) =>
			new Uint8Array(await (await this.#download(path)).arrayBuffer());
		const indexBytes = await bytes(index);
		const entries = parseIndex(indexBytes);
		const kept: Bundle[] = [];
		for (const other of others) {
			const response = await cache.match(other);
			const opened = response && (await openBundle(response, true).catch(() => undefined));
			if (opened) kept.push(opened);
		}
		if (!first && !isCheaper(entries, missingFrom(entries, kept))) return undefined;
		const whole = await assemble(indexBytes, entries, kept, async (name) => {
			const path = this.#plan.base + name;
			// An older version may have kept it as an entry of its own.
			const own = path.startsWith(this.#plan.codeRoot) && (await this.#caches.match(path));
			return own ? new Uint8Array(await own.arrayBuffer()) : bytes(path);
		});
		return (await isWhole(whole, integrity))
			? new Response(whole, { headers: { 'Content-Type': 'text/plain' } })
			: undefined;
	}

	/** The build's files a page names. */
	#codeOf(html: string): string[] {
		const { codeRoot } = this.#plan;
		const names = html.match(/_app\/immutable\/[\w./-]+/g) ?? [];
		return names.map((name) => codeRoot + name.slice('_app/immutable/'.length));
	}

	/** Which of this version's bundles holds the file. */
	async #ownBundle(path: string): Promise<string | undefined> {
		const name = this.#nameOf(path);
		for (const { url } of this.#plan.bundles) if ((await this.#open(url))?.has(name)) return url;
		return undefined;
	}

	async #fromOwn(path: string): Promise<Response | undefined> {
		const url = await this.#ownBundle(path);
		return url === undefined ? undefined : this.#read(url, path);
	}

	/** The file as the last complete version has it. */
	async #fromLastComplete(path: string): Promise<Response | undefined> {
		const shell = await this.#lastComplete();
		if (shell === undefined) return undefined;
		const entry = await this.#caches.match(path, { cacheName: shell });
		if (entry) return entry;
		for (const url of (await this.#neededBy(shell)) ?? []) {
			const file = await this.#read(url, path);
			if (file) return file;
		}
		return undefined;
	}

	/** The file from any bundle kept: an older version's, or a newer one's that is on its way. */
	async #fromAny(path: string): Promise<Response | undefined> {
		if (!(await this.#caches.has(BUNDLES))) return undefined;
		for (const request of await (await this.#caches.open(BUNDLES)).keys()) {
			const file = await this.#read(pathOf(request), path);
			if (file) return file;
		}
		return undefined;
	}

	async #read(url: string, path: string): Promise<Response | undefined> {
		const bundle = await this.#open(url);
		try {
			return await bundle?.read(this.#nameOf(path), this.#cacheControl(path));
		} catch {
			await this.#drop(url);
			return undefined;
		}
	}

	/**
	 * What the host says of the file. Chromium then takes code it has just run from its own memory when
	 * the page is loaded again; without it, it asks this worker for every file each time.
	 */
	#cacheControl(path: string): string {
		return path.startsWith(this.#plan.codeRoot)
			? 'public, max-age=31536000, immutable'
			: 'no-cache';
	}

	/** A file's name in a bundle. */
	#nameOf(path: string): string {
		return path.slice(this.#plan.base.length);
	}

	/** The kept bundle at `url`, or null when it is missing or not whole (then it is dropped). */
	#open(url: string): Promise<Bundle | null> {
		const known = this.#opened.get(url);
		if (known) return known;
		const opening = (async () => {
			const kept = await this.#caches.match(url, { cacheName: BUNDLES });
			if (!kept) return null;
			try {
				const own = this.#plan.bundles.find((bundle) => bundle.url === url);
				return await openBundle(kept, own?.inMemory ?? false);
			} catch (error) {
				// Another version's worker reads it: it is not for this one to delete.
				if (!(error instanceof UnknownFormat)) await this.#drop(url);
				return null;
			}
		})();
		opening.catch(() => this.#opened.delete(url));
		this.#opened.set(url, opening);
		return opening;
	}

	/** Forgets a bundle that cannot be read: its version is no longer complete, and `fill` fetches it. */
	async #drop(url: string): Promise<void> {
		this.#opened.set(url, Promise.resolve(null));
		await this.#caches
			.open(BUNDLES)
			.then((cache) => cache.delete(url))
			.catch(() => undefined);
	}

	/** What a version marked complete needs beside its page, or undefined: bundles, and scripts. */
	async #neededBy(shell: string): Promise<string[] | undefined> {
		const mark = await this.#caches.match(this.#mark, { cacheName: shell });
		return mark ? ((await mark.json()) as string[]) : undefined;
	}

	/** Whether all that `shell`'s page needs is kept. */
	async #isComplete(shell: string): Promise<boolean> {
		const page = await this.#caches.match(this.#plan.base, { cacheName: shell });
		if (!page) return false;
		const legacy = shell.startsWith(LEGACY_SHELL);
		const needed = legacy ? this.#codeOf(await page.text()) : await this.#neededBy(shell);
		// Every page names code: one that names none is not the app's.
		if (!needed?.length) return false;
		const within = legacy ? [LEGACY_CODE] : [BUNDLES, shell];
		const isKept = async (path: string) => {
			for (const cacheName of within)
				if (await this.#caches.match(path, { cacheName })) return true;
			return false;
		};
		return (await Promise.all(needed.map(isKept))).every(Boolean);
	}

	/** The newest other version that is complete (caches are listed oldest first). */
	async #lastComplete(): Promise<string | undefined> {
		const others = (await this.#caches.keys()).filter(
			(name) => (name.startsWith(SHELL) || name.startsWith(LEGACY_SHELL)) && name !== this.#shell
		);
		for (const name of others.reverse()) if (await this.#isComplete(name)) return name;
		return undefined;
	}

	/**
	 * Deletes what no version can use: always the versions before the last complete one, and once this
	 * one is complete with no other's page open (`done`) that one too, with the files only it needed.
	 * Nothing while another worker is on its way, which these caches also serve. The app opened offline
	 * at the very moment the older version goes may get its page and miss its code; opened again, it
	 * gets this one's.
	 */
	async #tidy(done: boolean): Promise<void> {
		const names = await this.#caches.keys();
		const older = done ? undefined : await this.#lastComplete();
		const needed = new Set([
			...this.#plan.bundles.map(({ url }) => url),
			...((older && (await this.#neededBy(older))) ?? [])
		]);
		const bundles = names.includes(BUNDLES) ? await this.#caches.open(BUNDLES) : undefined;
		const unused = ((await bundles?.keys()) ?? []).map(pathOf).filter((url) => !needed.has(url));
		if (this.#browser.replacing()) return;

		const ours = [this.#shell, older, BUNDLES, ON_DEMAND, MAP, LEGACY_CODE];
		for (const name of names) if (!ours.includes(name)) await this.#caches.delete(name);
		for (const url of unused) {
			await bundles?.delete(url);
			this.#opened.delete(url);
		}
		if (!done) return;
		const onDemand = new Set(this.#plan.onDemand);
		if (names.includes(LEGACY_CODE)) {
			const legacy = await this.#caches.open(LEGACY_CODE);
			const cache = await this.#caches.open(ON_DEMAND);
			for (const request of await legacy.keys()) {
				const file = onDemand.has(pathOf(request)) ? await legacy.match(request) : undefined;
				if (file) await cache.put(pathOf(request), file);
			}
			await this.#caches.delete(LEGACY_CODE);
		}
		await this.#prune(ON_DEMAND, (path) => onDemand.has(path));
		await this.#prune(MAP, (path) => path.startsWith(this.#plan.tileRoot));
	}

	async #prune(name: string, wanted: (path: string) => boolean): Promise<void> {
		if (!(await this.#caches.has(name))) return;
		const cache = await this.#caches.open(name);
		for (const request of await cache.keys())
			if (!wanted(pathOf(request))) await cache.delete(request);
	}
}
