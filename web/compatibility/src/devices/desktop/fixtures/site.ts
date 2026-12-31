// A tiny site for the desktop device's tests: every document defines its own minimal `window.__ci`
// (stand-ins for seek, target, paint, erase and url, plus a few readings the tests need), as the real
// site's injected bundle would.
import { createServer, type Server } from 'node:http';

const CI = `<script>
window.__ci = {
	seek: function (what) {
		document.querySelectorAll('[data-ci-target]').forEach(function (e) { e.removeAttribute('data-ci-target'); });
		var found = Array.prototype.filter.call(document.querySelectorAll(what.css), function (e) {
			return !what.text || e.textContent.indexOf(what.text) >= 0;
		})[0];
		if (!found) return 'missing';
		if (found.disabled) return 'disabled';
		found.scrollIntoView({ block: 'center' });
		found.setAttribute('data-ci-target', '');
		return 'found';
	},
	target: function () {
		var e = document.querySelector('[data-ci-target]');
		if (!e) return null;
		var r = e.getBoundingClientRect(), v = window.visualViewport;
		return {
			rect: { x: r.x, y: r.y, width: r.width, height: r.height },
			viewport: {
				innerWidth: innerWidth, innerHeight: innerHeight, devicePixelRatio: devicePixelRatio,
				visual: { offsetLeft: v.offsetLeft, offsetTop: v.offsetTop, width: v.width, height: v.height, scale: v.scale },
				scrollX: scrollX, scrollY: scrollY
			}
		};
	},
	paint: function () { return new Promise(function (done) { requestAnimationFrame(function () { requestAnimationFrame(done); }); }); },
	erase: function () {},
	url: function () { return location.href; },
	state: function () {
		return {
			path: location.pathname,
			width: innerWidth,
			height: innerHeight,
			ratio: devicePixelRatio,
			dark: matchMedia('(prefers-color-scheme: dark)').matches,
			reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
			forced: matchMedia('(forced-colors: active)').matches,
			coarse: matchMedia('(pointer: coarse)').matches,
			zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
			font: parseFloat(getComputedStyle(document.documentElement).fontSize),
			tiny: document.getElementById('tiny') ? document.getElementById('tiny').getBoundingClientRect().height : 0,
			clicks: window.clicks || 0,
			trusted: window.trusted || 0,
			keys: (window.keys || []).join(','),
			value: (document.querySelector('input') || {}).value,
			stored: localStorage.getItem('ci')
		};
	},
	markFramed: function () {
		var field = document.querySelector('iframe').contentDocument.querySelector('input');
		field.setAttribute('data-ci-target', '');
		field.focus();
		return true;
	},
	framedValue: function () {
		return document.querySelector('iframe').contentDocument.querySelector('input').value;
	},
	controlled: function () {
		return !!(navigator.serviceWorker && navigator.serviceWorker.controller);
	},
	store: function (value) { localStorage.setItem('ci', value); },
	leave: function (path, ms) { setTimeout(function () { location.href = path; }, ms); },
	slow: function (ms) { return new Promise(function (done) { setTimeout(function () { done(location.pathname); }, ms); }); },
	freeze: function () {
		for (;;) {}
	},
	spin: function () {
		var start = performance.now(), x = 0;
		for (var i = 0; i < 1e8; i++) x += Math.sqrt(i);
		return performance.now() - start + (x < 0 ? 1 : 0);
	}
};
</script>`;

/**
 * A page whose glide goes on as a press is ordered less than 500 ms after its last scroll: the button is gone
 * from under the pointer. It scrolled as it was first asked, or, with `on`, never stops. With stand-ins of the page's
 * own count of a press (page/press.ts).
 */
const gliding = (on: boolean) => `<!doctype html><title>Gliding</title>${CI}
<style>body { margin: 0; height: 100vh } button { position: absolute; top: 40px; left: 40px; width: 120px; height: 40px }</style>
<button onclick="window.clicks = (window.clicks || 0) + 1">Vai</button>
<script>
(function () {
	var seen, last;
	window.__ci.sinceScroll = function () {
		if (last === undefined || ${on}) last = performance.now();
		return Math.round(performance.now() - last);
	};
	window.__ci.pressArm = function () {
		var still = window.__ci.sinceScroll();
		seen = { doc: 'one', held: 0, down: 'body', up: 'body', click: null, away: null, stillFor: still, movedAfter: null };
		if (still < 500) document.querySelector('button').style.top = '240px';
		return 'one';
	};
	window.__ci.pressSeen = function () { return seen; };
	addEventListener('click', function (e) {
		seen.click = 'something';
		seen.away = e.target.closest && e.target.closest('button') ? null : 'body';
	}, true);
})();
</script>`;

const PAGES: Record<string, string> = {
	'/gliding': gliding(false),
	'/gliding-on': gliding(true),
	'/blank': `<!doctype html><title>Blank</title>${CI}`,
	'/page': `<!doctype html><html lang="it"><title>Pagina</title>${CI}
<style>body { margin: 0; font: 16px sans-serif } button, input { display: block; margin: 20px; font-size: 20px }</style>
<span id="tiny" style="font-size: 6px; line-height: 1">tiny</span>
<button id="go" onclick="window.clicks = (window.clicks || 0) + 1">Vai</button>
<form onsubmit="event.preventDefault(); window.keys = (window.keys || []).concat('submit')"><input name="q" autocomplete="off"></form>
<button id="open" onclick="window.open('/blank', '_blank')">Apri</button>
<button id="open2" onclick="window.open('/next', '_blank')">Apri ancora</button>
<button id="alert" onclick="setTimeout(function () { alert('Ciao'); }, 300)">Avvisa</button>
<script>
addEventListener('click', function (e) { if (e.isTrusted) window.trusted = (window.trusted || 0) + 1; }, true);
addEventListener('keydown', function (e) { window.keys = (window.keys || []).concat(e.key); }, true);
</script>`,
	'/next': `<!doctype html><title>Next</title>${CI}`,
	'/opener': `<!doctype html><title>Opener</title>${CI}
<button onclick="window.clicks = (window.clicks || 0) + 1; window.open('/closing', '_blank')">Apri</button>`,
	'/closing': `<!doctype html><title>Closing</title>${CI}
<button onclick="window.close()">Chiudi</button>`,
	// Its first script comes late, as behind another page's requests: until then it has no __ci.
	'/late': `<!doctype html><title>Late</title><script src="/late.js"></script>${CI}`,
	// A field in a same-origin frame, as a mirrored sign-in page has it.
	'/framed': `<!doctype html><title>Framed</title>${CI}<iframe srcdoc="<!doctype html><input name=user autocomplete=off>"></iframe>`,
	// Leaves for /next on its own two seconds after loading: the browser's refresh, not a script's timer.
	'/leaving': `<!doctype html><title>Leaving</title><meta http-equiv="refresh" content="2;url=/next">${CI}`
};

/** A worker that keeps /sw-page and answers with it when the network does not. */
const WORKER = `self.addEventListener('install', function (event) {
	event.waitUntil(caches.open('ci').then(function (cache) { return cache.add('/sw-page'); }));
	self.skipWaiting();
});
self.addEventListener('activate', function (event) { event.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function (event) {
	event.respondWith(fetch(event.request).catch(function () { return caches.match(event.request); }));
});`;

export interface TestSite {
	url(path: string): string;
	/** Every request fails, as without a network. */
	offline: boolean;
	close(): Promise<void>;
}

export async function serve(): Promise<TestSite> {
	const site = { offline: false };
	const server: Server = createServer((request, response) => {
		if (site.offline) return void request.socket.destroy();
		const path = new URL(request.url ?? '/', 'http://x').pathname;
		if (path === '/sw.js') {
			response.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
			return void response.end(WORKER);
		}
		if (path === '/late.js') {
			response.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
			return void setTimeout(() => response.end(), 700);
		}
		const page =
			path === '/sw-page'
				? `<!doctype html><title>Worker</title>${CI}<script>navigator.serviceWorker.register('/sw.js');</script>`
				: PAGES[path];
		response.writeHead(page ? 200 : 404, {
			'content-type': 'text/html; charset=utf-8',
			'cache-control': 'no-store'
		});
		response.end(page ?? 'Not found');
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const address = server.address();
	if (!address || typeof address !== 'object') throw Error('No address');
	return {
		get offline() {
			return site.offline;
		},
		set offline(value: boolean) {
			site.offline = value;
		},
		url: (path) => `http://127.0.0.1:${address.port}${path}`,
		close: () => new Promise((done) => server.close(() => done()))
	};
}
