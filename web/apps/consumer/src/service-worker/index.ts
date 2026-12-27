import { dev, version } from '$app/env';
import { self } from '$app/service-worker';
import { mapAssetsBase } from 'virtual:map-assets';
import { bundles, onDemand, scripts, statics } from 'virtual:offline';
import { OfflineFiles } from '#lib/offline/offlineFiles.ts';
import { Handover } from '#lib/offline/handover.ts';
import { isKeepOffline, isOtherTabs, SIGN_IN_PAGE } from '#lib/offline/message.ts';
import { pageFirstFromNetwork } from '#lib/offline/navigation.ts';

/*
 * Offline start and instant loads. Pages come from the network when it answers, so the next load
 * after a deploy runs it, and from the kept shell when it doesn't; the code and files they load
 * come from what lib/offline/offlineFiles.ts keeps. Personal data never passes through here: the
 * data layer keeps it in IndexedDB, and API calls (the relay, the services) go straight to the
 * network.
 *
 * Installing keeps only what the app starts from. The rest follows once a page, started and idle,
 * asks for it (data/serviceWorker.ts), at every start until all of it is here. A new version waits
 * for the pages of the old one to close, and is asked for its files while it waits: it usually
 * takes over with the whole app kept.
 */

const scope = new URL(self.registration.scope);
const at = (path: string) => new URL(path, scope).pathname;

const codeRoot = at('_app/immutable/');
const mapRoot = at('map-assets/');
const staticFiles = new Set(statics.map(at));
/** An older version's page, opened offline, may ask for files this one no longer has. */
const staticFolders = new Set(
	statics
		.filter((path) => path.includes('/'))
		.map((path) => at(path.slice(0, path.indexOf('/') + 1)))
);

/** Each version says here that it is installed, for an older one its browser tells nothing. */
const versions = new BroadcastChannel('mybicocca-versions');
const tell = () => versions.postMessage(version);

const handover = new Handover(
	version,
	() => (self.registration.active ? !!self.registration.waiting : undefined),
	tell
);

const files = new OfflineFiles(
	{
		version,
		base: at(''),
		codeRoot,
		tileRoot: at(`${mapAssetsBase}tiles/`),
		scripts: scripts.map(at),
		bundles: bundles.map(({ file, index, ...bundle }) => ({
			...bundle,
			url: at(file),
			index: at(index)
		})),
		onDemand: onDemand.map(at)
	},
	{
		caches,
		fetch: (input, init) => fetch(input, init),
		async room() {
			// Safari has no estimate before 17.
			const { quota, usage } = (await navigator.storage?.estimate?.().catch(() => undefined)) ?? {};
			return quota === undefined ? undefined : quota - (usage ?? 0);
		},
		replacing: () =>
			handover.newer || !!(self.registration.installing || self.registration.waiting),
		stop: handover.signal
	}
);

if (!dev) {
	versions.addEventListener('message', ({ data }) => handover.installed(data));

	self.addEventListener('install', (event) => event.waitUntil(files.install().then(tell)));

	self.addEventListener('activate', (event) => {
		handover.inCharge = true;
		event.waitUntil(
			(async () => {
				// Firefox shows its own error page when a preload fails, whatever is answered here: a
				// student offline would never see the kept page. It remembers the setting, so turn it off.
				const preload = self.registration.navigationPreload;
				if (navigator.userAgent.includes('Firefox/')) await preload?.disable();
				else await preload?.enable();
				await self.clients.claim();
			})()
		);
	});

	self.addEventListener('message', (event) => {
		const { data, ports } = event;
		if (isOtherTabs(data)) {
			const asking = (event.source as Client | null)?.id;
			event.waitUntil(
				self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(
					(all) =>
						ports[0]?.postMessage(
							all.filter(
								(client) =>
									client.id !== asking &&
									client.frameType !== 'nested' &&
									!SIGN_IN_PAGE.test(new URL(client.url).pathname)
							).length
						),
					() => ports[0]?.postMessage(null)
				)
			);
			return;
		}
		if (!isKeepOffline(data)) return;
		handover.asked(data.waiting);
		// Older versions' files can go once no page of theirs is open: this one's is the only page.
		const alone = async () =>
			data.version === version &&
			(await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).length <= 1;
		event.waitUntil(
			handover.hold(
				files.fill(alone).then(
					(complete) => ports[0]?.postMessage(complete),
					() => ports[0]?.postMessage(false)
				)
			)
		);
	});

	self.addEventListener('fetch', (event) => {
		// Pages are only ever given to the worker in charge.
		handover.inCharge = true;
		const { request } = event;
		const { origin, pathname } = new URL(request.url);
		if (request.method !== 'GET' || origin !== scope.origin) return;
		// Part of a file (a player seeking): none of those kept is a recording, and a whole file is no
		// answer to it.
		if (request.headers.has('Range')) return;
		// Keeping that fails must not fail the file too: the network still has it. Otherwise a failing
		// cache leaves the app's start blank.
		const kept = (answer: Promise<Response>) =>
			event.respondWith(answer.catch(() => fetch(request)));
		const later = (work: Promise<unknown>) => event.waitUntil(handover.hold(work));
		if (request.mode === 'navigate')
			event.respondWith(
				pageFirstFromNetwork(
					event.preloadResponse,
					() => fetch(request),
					() => fetch(request, { cache: 'no-store' }),
					() => files.page()
				)
			);
		else if (pathname.startsWith(codeRoot)) kept(files.code(request, later));
		else if (pathname.startsWith(mapRoot)) kept(files.map(request, later));
		else if (
			staticFiles.has(pathname) ||
			[...staticFolders].some((root) => pathname.startsWith(root))
		)
			kept(files.static(request));
	});
}
