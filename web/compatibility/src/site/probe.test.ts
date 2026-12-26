// The probe end to end: a `ws` client plays the page's half as the page bundle does it (birpc, JSON,
// errors serialized with their name, message and stack, `api` served by name).
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, describe, it } from 'node:test';
import { createBirpc } from 'birpc';
import { WebSocket } from 'ws';
import type { PageCore } from '../page/contract.ts';
import { ProbeError, type Site } from './contract.ts';
import type { WSContext } from 'hono/ws';
import { PROBE_DOC_PARAM, PROBE_PATH } from '../page/options.ts';
import { serveWith } from './server.ts';
import { ProbeServer } from './probe.ts';
import { bundles, makeBuilds, setupOf } from './sampleBuilds.ts';

const builds = makeBuilds();
const bundle = await bundles();
let site: Site;

before(async () => {
	site = await serveWith({ probe: true }, { builds, bundle });
});
after(async () => {
	await site.close();
	builds.remove();
});

const never = () => new Promise<never>(() => {});
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

/** Closes a document's socket, and waits until the site has seen it go. */
async function drop(socket: WebSocket) {
	socket.terminate();
	await settle();
}

/** A document connecting as the page bundle does. */
async function page(api: Partial<PageCore>, build: 'prod' | 'demo' = 'demo', doc?: string) {
	const port = site[build];
	const query = doc ? `?${PROBE_DOC_PARAM}=${doc}` : '';
	const socket = new WebSocket(`ws://127.0.0.1:${port}${PROBE_PATH}${query}`, {
		origin: `http://127.0.0.1:${port}`
	});
	createBirpc<Record<string, never>, Partial<PageCore>, false>(api, {
		post: (data: string) => socket.send(data),
		on: (listener) => socket.on('message', (data) => listener(String(data))),
		serialize: (value) =>
			JSON.stringify(value, (_key, v: unknown) =>
				v instanceof Error ? { name: v.name, message: v.message, stack: v.stack } : v
			),
		deserialize: (data: string) => JSON.parse(data),
		bind: 'functions',
		proxify: false,
		timeout: -1
	});
	await once(socket, 'open');
	// The server's half is attached once the open has been handled.
	await settle();
	return socket;
}

async function rejectsWith(promise: Promise<unknown>, kind: ProbeError['kind']) {
	await assert.rejects(promise, (error: unknown) => {
		assert.ok(error instanceof ProbeError, String(error));
		assert.equal(error.kind, kind);
		return true;
	});
}

describe('the probe', () => {
	it('tells the page to connect', async () => {
		const script = await (await fetch(site.url('demo', '__ci/setup.js'))).text();
		assert.equal(setupOf(script).probe, true);
	});

	it('is silent with no document connected', async () => {
		assert.ok(site.probe);
		await rejectsWith(site.probe.call('url', [], 100), 'silent');
		await rejectsWith(site.probe.next(site.probe.generation, 100), 'silent');
	});

	it('calls the page by name and returns its answer', async () => {
		const probe = site.probe!;
		const before = probe.generation;
		const socket = await page({
			url: () => 'http://127.0.0.1/a',
			seek: (what) => (what.css === '#x' ? 'found' : 'missing')
		});
		assert.equal(probe.generation, before + 1);
		await probe.next(before);
		assert.equal(await probe.call('url', []), 'http://127.0.0.1/a');
		assert.equal(await probe.call('seek', [{ css: '#x' }]), 'found');
		await drop(socket);
	});

	it('waits for a document to connect, within the timeout', async () => {
		const probe = site.probe!;
		const answer = probe.call('url', [], 2000);
		const socket = await page({ url: () => 'later' });
		assert.equal(await answer, 'later');
		await drop(socket);
	});

	it('passes on what the page threw, as an error of its own', async () => {
		const socket = await page({
			seek: () => {
				throw new TypeError('no such control');
			}
		});
		await assert.rejects(site.probe!.call('seek', [{ css: 'a' }]), (error: Error) => {
			assert.ok(!(error instanceof ProbeError));
			assert.equal(error.name, 'TypeError');
			assert.match(error.message, /window\.__ci\.seek threw in the page: no such control/);
			return true;
		});
		await drop(socket);
	});

	it('times out when the document does not answer', async () => {
		const socket = await page({ paint: never });
		await rejectsWith(site.probe!.call('paint', [], 150), 'timeout');
		await drop(socket);
	});

	it('fails as unloaded when the document goes away mid-call', async () => {
		const socket = await page({ paint: never });
		const call = rejectsWith(site.probe!.call('paint', [], 5000), 'unloaded');
		setTimeout(() => socket.close(), 50);
		await call;
		await settle();
	});

	it('calls the newest document by default and any live one by id; a new one fails nothing', async () => {
		const probe = site.probe!;
		const opener = await page({ paint: never, url: () => 'http://opener/' }, 'demo', 'tab-1');
		const generation = probe.generation;
		const waiting = probe.call('paint', [], 400, 'tab-1');
		const tab = await page({ url: () => 'http://tab/' }, 'prod', 'tab-2');
		assert.equal(probe.generation, generation + 1);
		await probe.next(generation, 100);
		assert.equal(probe.newest, 'tab-2');
		assert.deepEqual(
			probe.documents().map(({ id, url }) => ({ id, url })),
			[
				{ id: 'tab-1', url: 'http://opener/' },
				{ id: 'tab-2', url: 'http://tab/' }
			]
		);
		assert.ok(probe.documents().every((d) => d.connectedAt <= Date.now() && d.connectedAt > 0));
		// The opener is still asked what it is asked: its call runs out its own time, not `unloaded`.
		await rejectsWith(waiting, 'timeout');
		assert.equal(await probe.call('url', []), 'http://tab/');
		assert.equal(await probe.call('url', [], 1000, 'tab-1'), 'http://opener/');
		// The tab closes as a page does: it is gone, and the opener is the newest again.
		tab.close(1001, 'Going away');
		await settle();
		assert.equal(probe.newest, 'tab-1');
		assert.deepEqual(
			probe.documents().map((d) => d.id),
			['tab-1']
		);
		const start = performance.now();
		await rejectsWith(probe.call('url', [], 5000, 'tab-2'), 'unloaded');
		assert.ok(performance.now() - start < 100, 'at once');
		assert.equal(await probe.call('url', []), 'http://opener/');
		await rejectsWith(probe.call('url', [], 200, 'never-seen'), 'silent');
		await drop(opener);
	});

	it('waits for a newer document after a newer one left, never at once (an opener after its sign-in tab closed)', async () => {
		const probe = site.probe!;
		const opener = await page({ url: () => 'http://opener/' }, 'demo', 'opener-1');
		const tab = await page({ url: () => 'http://tab/' }, 'prod', 'signin-1');
		tab.close(1001, 'Going away');
		await settle();
		assert.equal(probe.newest, 'opener-1');
		// The newest live document is older than the counter: nothing new has connected since.
		const start = performance.now();
		await rejectsWith(probe.next(probe.generation, 300), 'silent');
		assert.ok(performance.now() - start >= 250, 'it waited instead of answering at once');
		// The next document does count.
		const generation = probe.generation;
		const waiting = probe.next(generation, 3000);
		const next = await page({ url: () => 'http://next/' }, 'demo', 'next-1');
		await waiting;
		assert.equal(probe.newest, 'next-1');
		await drop(next);
		await drop(opener);
	});

	it('takes a dropped socket coming back from the same document as that document', async () => {
		const probe = site.probe!;
		const first = await page({ paint: never, url: () => 'before' }, 'demo', 'doc-a');
		const generation = probe.generation;
		// Its answer goes with the socket: the call is neither sent again nor failed as unloaded.
		const waiting = rejectsWith(probe.call('paint', [], 1500), 'timeout');
		await settle();
		first.terminate(); // a dropped connection (1006), not a page leaving
		await settle();
		const asked = probe.call('url', [], 3000); // waits for the document to come back
		const again = await page({ url: () => 'after' }, 'demo', 'doc-a');
		assert.equal(await asked, 'after');
		assert.equal(probe.generation, generation, 'the same document');
		await rejectsWith(probe.next(generation, 200), 'silent');
		await waiting;
		await drop(again);
	});

	it('keeps a dropped document while another connects, and takes it back', async () => {
		const probe = site.probe!;
		const old = await page({ paint: never }, 'demo', 'doc-b');
		const generation = probe.generation;
		const waiting = rejectsWith(probe.call('paint', [], 1500, 'doc-b'), 'timeout');
		await settle();
		old.terminate();
		await settle();
		const fresh = await page({ url: () => 'new' }, 'demo', 'doc-c');
		assert.equal(probe.generation, generation + 1);
		assert.equal(await probe.call('url', []), 'new');
		// Still live: its reconnect is taken, as the same document.
		const back = await page({ url: () => 'back' }, 'demo', 'doc-b');
		assert.equal(probe.generation, generation + 1);
		assert.equal(await probe.call('url', [], 1000, 'doc-b'), 'back');
		assert.equal(probe.newest, 'doc-c');
		await waiting;
		await drop(fresh);
		await drop(back);
	});

	it('refuses a document that left coming back, and changes nothing', async () => {
		const probe = site.probe!;
		const leaving = await page({ url: () => 'gone' }, 'demo', 'doc-e');
		leaving.close(1001, 'Going away');
		await settle();
		const generation = probe.generation;
		const late = new WebSocket(
			`ws://127.0.0.1:${site.demo}${PROBE_PATH}?${PROBE_DOC_PARAM}=doc-e`,
			{ origin: `http://127.0.0.1:${site.demo}` }
		);
		const [code] = (await once(late, 'close')) as [number];
		assert.equal(code, 4001);
		assert.equal(probe.generation, generation);
		assert.ok(!probe.documents().some((d) => d.id === 'doc-e'));
	});

	it('fails calls as unloaded when a named document closes its socket as it leaves', async () => {
		const socket = await page({ paint: never }, 'demo', 'doc-d');
		const waiting = rejectsWith(site.probe!.call('paint', [], 5000), 'unloaded');
		await settle();
		socket.close(1001, 'Going away');
		await waiting;
		await settle();
	});

	it('accepts only the site’s own pages', async () => {
		const port = site.demo;
		const socket = new WebSocket(`ws://127.0.0.1:${port}${PROBE_PATH}`, {
			origin: 'http://evil.example'
		});
		socket.on('error', () => {});
		const [, response] = (await once(socket, 'unexpected-response')) as [
			unknown,
			{ statusCode: number }
		];
		assert.equal(response.statusCode, 403);
		socket.terminate();
	});

	it('is not served unless asked for', async () => {
		const other = await serveWith({}, { builds, bundle });
		try {
			assert.equal(other.probe, undefined);
			const socket = new WebSocket(`ws://127.0.0.1:${other.demo}${PROBE_PATH}`, {
				origin: `http://127.0.0.1:${other.demo}`
			});
			await assert.rejects(once(socket, 'open'));
			socket.terminate();
		} finally {
			await other.close();
		}
	});

	it('ends waiting calls when the site closes', async () => {
		const other = await serveWith({ probe: true }, { builds, bundle });
		const port = other.demo;
		const socket = new WebSocket(`ws://127.0.0.1:${port}${PROBE_PATH}`, {
			origin: `http://127.0.0.1:${port}`
		});
		await once(socket, 'open');
		await settle();
		const call = rejectsWith(other.probe!.call('paint', [], 5000), 'unloaded');
		await other.close();
		await call;
		// Nothing can connect any more: a call fails at once rather than at its timeout.
		const start = performance.now();
		await rejectsWith(other.probe!.call('url', [], 5000), 'silent');
		await rejectsWith(other.probe!.next(0, 5000), 'silent');
		assert.ok(performance.now() - start < 100);
	});
});

describe('a document whose socket dropped', () => {
	/** A page on a socket of its own making, talking to the probe directly. */
	function fake(probe: ProbeServer, doc: string, api: Partial<PageCore>) {
		const events = probe.events(doc);
		let deliver: (data: string) => void = () => {};
		const socket = {
			readyState: 1,
			send: (data: string) => queueMicrotask(() => deliver(data)),
			close: () => {},
			raw: undefined
		} as unknown as WSContext;
		createBirpc<Record<string, never>, Partial<PageCore>, false>(api, {
			post: (data: string) => queueMicrotask(() => events.onMessage?.({ data } as never, socket)),
			on: (listener) => {
				deliver = listener;
			},
			serialize: (value) => JSON.stringify(value),
			deserialize: (data: string) => JSON.parse(data),
			bind: 'functions',
			proxify: false,
			timeout: -1
		});
		events.onOpen?.(new Event('open'), socket);
		return { drop: () => events.onClose?.({ code: 1006 } as never, socket) };
	}

	it('is gone once its time to come back runs out: calls fail as unloaded, and it is refused', async () => {
		const probe = new ProbeServer({ grace: 100 });
		const tab = fake(probe, 'tab-x', { paint: never });
		const waiting = rejectsWith(probe.call('paint', [], 5000, 'tab-x'), 'unloaded');
		await settle();
		tab.drop();
		assert.deepEqual(
			probe.documents().map((d) => d.id),
			['tab-x'],
			'kept while it may come back'
		);
		await waiting;
		assert.deepEqual(probe.documents(), []);
		await rejectsWith(probe.call('url', [], 5000, 'tab-x'), 'unloaded');
		probe.close();
	});
});
