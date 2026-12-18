import { WebSocketServer } from 'ws';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

// A fixed set of DOM queries on the disposable local site. Safari can lose its
// inspector connection when the keyboard, Settings or a new document takes focus.
export function bridge() {
	let current,
		id = 0;
	const pending = new Map();
	const clients = new Set();
	function attach(server) {
		const sockets = new WebSocketServer({
			server,
			path: '/__ci',
			maxPayload: 65536,
			verifyClient: ({ origin, req }) =>
				origin === 'http://127.0.0.1:' + server.address().port &&
				req.headers.host === '127.0.0.1:' + server.address().port
		});
		sockets.on('connection', (socket) => {
			current = socket;
			clients.add(socket);
			socket.on('close', () => clients.delete(socket));
			socket.on('error', (e) => console.error(e.message));
			socket.on('message', (data) => {
				if (current !== socket) return;
				const message = JSON.parse(data);
				pending.get(message.id)?.(message);
			});
		});
	}
	function serve(req, res, folder) {
		const path = req.url.split('?')[0];
		if (['/__ci/probe.js', '/__ci/checks.js', '/__ci/markers.js'].includes(path)) {
			res.setHeader('Content-Type', 'text/javascript');
			res.end(readFileSync(new URL('./' + path.split('/').pop(), import.meta.url)));
		} else if (path === '/__ci/reset') {
			res.setHeader('Content-Type', 'text/html');
			res.setHeader('Cache-Control', 'no-store');
			res.end(
				'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><script type="module" src="/__ci/probe.js"></script>'
			);
		} else if (
			req.headers['sec-fetch-dest'] === 'document' ||
			req.headers.accept?.includes('text/html') ||
			path === '/'
		) {
			res.setHeader('Content-Type', 'text/html');
			res.setHeader('Cache-Control', 'no-store');
			res.end(
				readFileSync('../web-app/' + folder + '/index.html', 'utf8').replace(
					'</head>',
					'<script type="module" src="/__ci/probe.js"></script></head>'
				)
			);
		} else return false;
		return true;
	}
	async function waitFor(test, description, timeout = 30000) {
		const end = Date.now() + timeout;
		do {
			if (await test()) return;
			await delay(200);
		} while (Date.now() < end);
		throw Error('Timed out waiting for ' + description);
	}
	async function ask(action, arg) {
		const key = ++id;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				pending.delete(key);
				reject(Error('No page response to ' + action));
			}, 15000);
			pending.set(key, ({ error, value }) => {
				clearTimeout(timer);
				pending.delete(key);
				if (error) reject(Error(error));
				else resolve(value);
			});
			current.send(JSON.stringify({ id: key, action, arg }));
		});
	}
	async function loadDocument(url) {
		const previous = url ? current : undefined;
		if (url) await ask('go', url);
		await waitFor(
			() => current && current !== previous && current.readyState === 1,
			'new document ' + (url || 'login'),
			45000
		);
	}
	async function goto(url) {
		if (!url) return loadDocument();
		// Unload active SvelteKit navigation, PDF and map views before the next
		// scenario. Safari can otherwise restore the previous route on pagehide.
		const blank = new URL('/__ci/reset', url).href;
		await loadDocument(blank);
		await waitFor(async () => (await ask('url')) === blank, 'blank test document');
		await loadDocument(url);
		const path = new URL(url).pathname;
		await waitFor(async () => {
			const actual = new URL(await ask('url')).pathname;
			return actual === path || (path === '/settings' && actual === '/settings/appearance');
		}, path);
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
