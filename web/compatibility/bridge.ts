import { WebSocketServer, type WebSocket } from 'ws';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';

/** What `bridge()` returns: the test's half of the probe. */
export type Bridge = ReturnType<typeof bridge>;

/** A page's failure to answer: `unloaded` when its document went away first, `silent` when it never did. */
export type PageError = Error & { unloaded?: boolean; silent?: boolean };

/** A question sent to the page, waiting for its answer. */
type Pending = {
	socket: WebSocket | undefined;
	gone: () => void;
	settle: (message: { error?: string; value?: unknown }) => void;
};

// A fixed set of DOM queries on the disposable local site. Safari can lose its
// inspector connection when the keyboard, Settings or a new document takes focus.
export function bridge() {
	let current: WebSocket | undefined,
		id = 0;
	const pending = new Map<number, Pending>();
	const clients = new Set<WebSocket>();
	function attach(server: Server) {
		const sockets = new WebSocketServer({
			server,
			path: '/__ci',
			maxPayload: 65536,
			verifyClient: ({ origin, req }: { origin: string; req: IncomingMessage }) =>
				origin === 'http://127.0.0.1:' + (server.address() as AddressInfo).port &&
				req.headers.host === '127.0.0.1:' + (server.address() as AddressInfo).port
		});
		sockets.on('connection', (socket) => {
			current = socket;
			clients.add(socket);
			socket.on('close', () => {
				clients.delete(socket);
				for (const request of [...pending.values()]) if (request.socket === socket) request.gone();
			});
			socket.on('error', (e) => console.error(e.message));
			socket.on('message', (data) => {
				if (current !== socket) return;
				// A Buffer, which JSON.parse reads as its text.
				const message = JSON.parse(data as unknown as string);
				pending.get(message.id)?.settle(message);
			});
		});
	}
	function serve(req: IncomingMessage, res: ServerResponse) {
		const path = req.url!.split('?')[0];
		// The page's half of the probe, served as written with its types blanked out.
		if (/^\/__ci\/(probe|checks|markers|audit|page)\.ts$/.test(path)) {
			res.setHeader('Content-Type', 'text/javascript');
			const source = readFileSync(new URL('./' + path.split('/').pop(), import.meta.url), 'utf8');
			res.end(stripTypeScriptTypes(source));
		} else if (path === '/__ci/reset') {
			res.setHeader('Content-Type', 'text/html');
			res.setHeader('Cache-Control', 'no-store');
			res.end(
				'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><script type="module" src="/__ci/probe.ts"></script>'
			);
		} else return false;
		return true;
	}
	// Polls may span a navigation. One cut off by its document unloading asks the next document.
	async function waitFor(
		test: () => unknown,
		description: string | (() => string),
		timeout = 30000
	) {
		const end = Date.now() + timeout;
		do {
			try {
				if (await test()) return;
			} catch (error) {
				if (!(error as PageError).unloaded) throw error;
			}
			await delay(200);
		} while (Date.now() < end);
		throw Error(
			'Timed out waiting for ' + (typeof description === 'function' ? description() : description)
		);
	}
	/** Resolves to what the page's command returned, as JSON carried it. */
	function ask(action: string, arg?: unknown, timeout = 30000) {
		const key = ++id,
			socket = current;
		return new Promise<any>((resolve, reject) => {
			const finish = (done: (value: unknown) => void, value: unknown) => {
				clearTimeout(timer);
				pending.delete(key);
				done(value);
			};
			const gone = () =>
				finish(reject, Object.assign(Error('Page unloaded during ' + action), { unloaded: true }));
			const timer = setTimeout(
				() =>
					finish(reject, Object.assign(Error('No page response to ' + action), { silent: true })),
				timeout
			);
			pending.set(key, {
				socket,
				gone,
				settle: ({ error, value }: { error?: string; value?: unknown }) =>
					error ? finish(reject, Error(error)) : finish(resolve, value)
			});
			if (socket?.readyState !== 1) return gone();
			socket.send(JSON.stringify({ id: key, action, arg }));
		});
	}
	async function loadDocument(url?: string) {
		const previous = url ? current : undefined;
		if (url)
			await ask('go', url).catch((error) => {
				if (!error.unloaded) throw error;
			});
		await waitFor(
			() => current && current !== previous && current.readyState === 1,
			'new document ' + (url || 'login'),
			45000
		);
	}
	/** `between` runs on the blank page, where nothing of the app holds its storage. */
	async function goto(url?: string, between?: () => unknown) {
		if (!url) return loadDocument();
		// Unload active PDF and map views before the next scenario.
		const blank = new URL('/__ci/reset', url).href;
		let seen: string | undefined;
		const reached = (expected: (at: string) => boolean) =>
			waitFor(
				async () => expected((seen = await ask('url'))),
				() => 'navigation to ' + url + ', the page is at ' + seen
			);
		await loadDocument(blank);
		await reached((at) => at === blank);

		await between?.();
		await loadDocument(url);
		const path = new URL(url).pathname;
		await reached((at) => {
			const actual = new URL(at).pathname;
			return actual === path || (path === '/settings' && actual === '/settings/appearance');
		});
	}
	return {
		attach,
		serve,
		ask,
		goto,
		waitFor,
		close: () => {
			for (const socket of clients) socket.terminate();
		}
	};
}
