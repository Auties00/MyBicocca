// The probe end to end: a `ws` client plays the page's half as the page bundle does it (birpc, JSON,
// errors serialized with their name, message and stack, `api` served by name).
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, describe, it } from 'node:test';
import { createBirpc } from 'birpc';
import { WebSocket } from 'ws';
import type { PageCore } from '../page/contract.ts';
import { ProbeError, type Site } from './contract.ts';
import { PROBE_DOC_PARAM, PROBE_PATH, serveWith } from './index.ts';
import { bundles, makeBuilds, setupOf } from './testing.ts';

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

	it('asks only the newest document; calls left with an older one fail as unloaded', async () => {
		const probe = site.probe!;
		const old = await page({ paint: never, url: () => 'old' });
		const generation = probe.generation;
		const call = rejectsWith(probe.call('paint', [], 5000), 'unloaded');
		const waiting = probe.next(generation, 5000);
		const fresh = await page({ url: () => 'new' }, 'prod');
		await call;
		await waiting;
		assert.equal(probe.generation, generation + 1);
		assert.equal(await probe.call('url', []), 'new');
		await drop(old);
		assert.equal(await probe.call('url', []), 'new', 'the older one going changes nothing');
		await drop(fresh);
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

	it('takes a socket from another document as a new document, failing what the old one had', async () => {
		const probe = site.probe!;
		const old = await page({ paint: never }, 'demo', 'doc-b');
		const generation = probe.generation;
		const waiting = rejectsWith(probe.call('paint', [], 5000), 'unloaded');
		await settle();
		old.terminate();
		await settle();
		const fresh = await page({ url: () => 'new' }, 'demo', 'doc-c');
		await waiting;
		assert.equal(probe.generation, generation + 1);
		await probe.next(generation, 100);
		assert.equal(await probe.call('url', []), 'new');
		// The replaced document coming back late is refused, and changes nothing.
		const late = new WebSocket(
			`ws://127.0.0.1:${site.demo}${PROBE_PATH}?${PROBE_DOC_PARAM}=doc-b`,
			{ origin: `http://127.0.0.1:${site.demo}` }
		);
		const [code] = (await once(late, 'close')) as [number];
		assert.equal(code, 4001);
		assert.equal(probe.generation, generation + 1);
		assert.equal(await probe.call('url', []), 'new');
		await drop(fresh);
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
