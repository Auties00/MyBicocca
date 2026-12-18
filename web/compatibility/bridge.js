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
			socket.on('close', () => {
				clients.delete(socket);
				for (const request of [...pending.values()]) if (request.socket === socket) request.gone();
			});
			socket.on('error', (e) => console.error(e.message));
			socket.on('message', (data) => {
				if (current !== socket) return;
				const message = JSON.parse(data);
				pending.get(message.id)?.settle(message);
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
	// Polls may span a navigation. One cut off by its document unloading asks the next document.
	async function waitFor(test, description, timeout = 30000) {
		const end = Date.now() + timeout;
		do {
			try {
				if (await test()) return;
			} catch (error) {
				if (!error.unloaded) throw error;
			}
			await delay(200);
		} while (Date.now() < end);
		throw Error(
			'Timed out waiting for ' + (typeof description === 'function' ? description() : description)
		);
	}
	function ask(action, arg, timeout = 30000) {
		const key = ++id,
			socket = current;
		return new Promise((resolve, reject) => {
			const finish = (done, value) => {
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
				settle: ({ error, value }) =>
					error ? finish(reject, Error(error)) : finish(resolve, value)
			});
			if (socket?.readyState !== 1) return gone();
			socket.send(JSON.stringify({ id: key, action, arg }));
		});
	}
	async function loadDocument(url) {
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
	async function goto(url) {
		if (!url) return loadDocument();
		// Unload active PDF and map views before the next scenario.
		const blank = new URL('/__ci/reset', url).href;
		let seen;
		const reached = (expected) =>
			waitFor(
				async () => expected((seen = await ask('url'))),
				() => 'navigation to ' + url + ', the page is at ' + seen
			);
		await loadDocument(blank);
		await reached((at) => at === blank);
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
