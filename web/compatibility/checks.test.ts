import { runInNewContext } from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { PNG } from 'pngjs';
import { bridge } from './bridge.ts';
import { type IosTarget, type SweepTarget, targets } from './matrix.ts';
import type { Collected } from './publish.ts';
import type { Scenario } from './report.ts';
import { check, inspectPage } from './checks.ts';
import { locate, restored, orient } from './device.ts';

test('every page is swept exactly once per browser', async () => {
	const { share } = await import('./sweep.ts');
	const { pages } = await import('./pages.ts');
	for (const browser of ['chrome', 'firefox', 'safari']) {
		const parts = targets.filter(
			(t): t is SweepTarget => t.kind === 'sweep' && t.browser === browser
		);
		const swept = parts.flatMap((t) => share(t.shard, t.count).map((job) => job.route));
		// The security page goes twice: once more with its dialog open.
		assert.deepEqual(swept.sort(), [...pages, 'settings/security'].sort());
	}
});

test('every quarantined target names its problem, links an issue and has not expired', async () => {
	const { quarantine } = await import('./matrix.ts');
	for (const [id, entry] of Object.entries(quarantine)) {
		assert.ok(entry.reason, id);
		assert.match(entry.issue, /^https:\/\/github\.com\/.+\/issues\/\d+$/, id);
		assert.ok(Date.parse(entry.expires) > Date.now(), `${id} expired on ${entry.expires}`);
	}
});

test('unique jobs cover every generation and device family', () => {
	assert.equal(new Set(targets.map((t) => t.id)).size, targets.length);
	assert.ok(targets.length < 256);
	for (const version of [15, 16, 17, 18, 26, 27]) {
		const devices = targets
			.filter((t): t is IosTarget => t.kind === 'ios' && parseInt(t.version) === version)
			.flatMap((t) => t.devices);
		assert.equal(devices.filter((d) => d.startsWith('iPhone')).length, 3);
		assert.equal(devices.filter((d) => d.startsWith('iPad')).length, 2);
	}
	for (const browser of ['chrome', 'firefox'])
		for (let api = 31; api <= 37; api++)
			assert.deepEqual(
				targets
					.filter((t) => t.kind === 'android' && parseInt(t.api) === api && t.browser === browser)
					.map((t) => t.family)
					.sort(),
				['foldable', 'phone', 'tablet']
			);
});
test('a toolbar hiding even one edge fails before tapping', () => {
	const image = new PNG({ width: 100, height: 100 });
	for (const [y, color] of [
		[30, [255, 0, 165]],
		[50, [0, 255, 109]],
		[70, [70, 0, 255]]
	] as const) {
		for (let dy = -2; dy <= 2; dy++)
			for (let dx = -3; dx <= 3; dx++)
				image.data.set([...color, 255], ((y + dy) * 100 + 50 + dx) * 4);
	}
	const point = locate(PNG.sync.write(image));
	assert.equal(point!.x, 50);
	assert.equal(point!.y, 50);
	image.data.fill(0, 68 * 400);
	assert.throws(() => locate(PNG.sync.write(image)), /missing/);
	assert.throws(() => locate(PNG.sync.write(image), true), /missing/);
	image.data.fill(0);
	assert.equal(locate(PNG.sync.write(image), true), null);
	assert.throws(() => locate(PNG.sync.write(image)), /missing/);
	assert.throws(() => check({ violation: 'Control covered' }), /covered/);
});

test('dialog buttons must clear both viewport edges and hit the intended control', () => {
	const button = {
		getBoundingClientRect: () => ({
			top: 500,
			bottom: 540,
			left: 20,
			right: 80,
			width: 60,
			height: 40
		}),
		contains: (node: unknown) => node === button
	};
	const viewport = { width: 320, height: 540, offsetTop: 0, offsetLeft: 0, scale: 1 };
	const document = {
		documentElement: { clientWidth: 320, scrollWidth: 320 },
		querySelector: () => button,
		elementFromPoint: (_x: number, _y: number): object => button
	};
	const inspect = () =>
		check(
			runInNewContext('(' + inspectPage.toString() + ')("button")', {
				window: { visualViewport: viewport },
				document,
				location: { href: 'http://localhost/' }
			})
		);
	assert.equal(inspect().y, 520);
	viewport.height = 520;
	assert.throws(inspect, /outside visible viewport/);
	viewport.offsetTop = 510;
	assert.throws(inspect, /outside visible viewport/);
	viewport.offsetTop = 20;
	assert.equal(inspect().x, 50);
	document.elementFromPoint = (_x, y) => (y > 536 ? { tagName: 'NAV' } : button);
	assert.throws(inspect, /covered by NAV/);
	document.documentElement.scrollWidth = 360;
	assert.throws(inspect, /Horizontal page overflow/);
});

test('rotation allows fractional rounding but catches a missing action', () => {
	function button(offset: number | null) {
		const image = new PNG({ width: 120, height: 120 });
		if (offset !== null)
			for (let y = 50 + offset; y < 70 + offset; y++)
				image.data.fill(255, 4 * (120 * y + 30), 4 * (120 * y + 90));
		return PNG.sync.write(image);
	}
	assert.ok(restored(button(0), button(1)));
	assert.ok(!restored(button(0), button(4)));
	assert.ok(!restored(button(0), button(null)));
	// In blocks of 16, as the desktop compares a turned dialog: an edge a pixel lower is the same.
	assert.ok(restored(button(0), button(1), 16));
	assert.ok(!restored(button(0), button(null), 16));
});

test('simctl Landscape Left maps raw pixels to the coordinate space used by taps', () => {
	const raw = new PNG({ width: 2, height: 4 });
	raw.data.fill(255, 4, 8);
	const portrait = PNG.sync.write(raw);
	assert.equal(orient(portrait, false), portrait);
	const rotated = PNG.sync.read(orient(portrait, true));
	assert.deepEqual([rotated.width, rotated.height], [4, 2]);
	assert.equal(rotated.data[0], 255);
	assert.equal(rotated.data[4], 0);
});

test('a question cut off by a navigation goes to the next document, a silent page fails', async () => {
	const probe = bridge(),
		server = createServer();
	probe.attach(server);
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
	const open = async (answer: (socket: WebSocket, message: { id: unknown }) => void) => {
		const socket = new WebSocket(origin.replace('http', 'ws') + '/__ci', { origin });
		socket.on('message', (data) => answer(socket, JSON.parse(String(data))));
		await once(socket, 'open');
		return socket;
	};
	try {
		await open((socket) => {
			socket.close();
			void open((next, { id }) => next.send(JSON.stringify({ id, value: true })));
		});
		await probe.goto();
		await assert.rejects(probe.ask('exists'), { unloaded: true });
		await probe.waitFor(() => probe.ask('exists'), 'the next document', 5000);
		await open(() => {});
		await probe.waitFor(async () => true, 'connection');
		await assert.rejects(probe.ask('frame', undefined, 100), { silent: true });
	} finally {
		probe.close();
		server.close();
		server.closeAllConnections();
	}
});

const { readFileSync, readdirSync } = await import('node:fs');
const files = (dir: string, test: (file: string) => boolean) =>
	readdirSync(dir, { recursive: true })
		.map((f) => String(f).replaceAll('\\', '/'))
		.filter(test);

test('every page of the app is opened', async () => {
	const { pages } = await import('./pages.ts');
	const opened = pages.map((p) => p.split('?')[0]);
	// Reached only through something a student starts: the flows open them.
	const started = [
		'elearning/[course]/quiz/[quiz]/attempt/[attempt]',
		'elearning/[course]/assignment/[assign]/submit'
	];
	const missing = files('../web-app/src/routes/(app)', (f) => f.endsWith('+page.svelte'))
		.map((f) => f.replace(/\/?\+page\.svelte$/, '').replace(/\/?\([^)]*\)/g, ''))
		.filter((route) => {
			const shape = new RegExp(
				'^' + route.replace(/[.*+?^${}()|\\]/g, '\\$&').replace(/\[[^\]]*\]+/g, '[^/]+') + '$'
			);
			return !opened.some((p) => shape.test(p));
		});
	assert.deepEqual(
		missing.filter((route) => !started.includes(route)),
		[]
	);
});

test('the comment keeps every job, never ticks a run that stopped, and fits', async () => {
	const { comment, toRows } = await import('./publish.ts');
	const { targets } = await import('./matrix.ts');
	const report = (over?: Partial<Collected>): Collected => ({
		started: 0,
		ended: 60000,
		device: 'd',
		screen: 's',
		version: '1',
		browser: 'b',
		scenarios: [{ name: 'a', status: 'passed', at: 0 }],
		...over
	});
	const one = targets[0];
	const ok = (reports: Collected[], conclusion: string) =>
		toRows(one, reports, { conclusion }).map((r) => r.ok);
	assert.deepEqual(ok([report()], 'success'), [true]);
	assert.deepEqual(ok([report({ ended: undefined })], 'cancelled'), [false]);
	assert.deepEqual(ok([], 'failure'), [false]);
	assert.deepEqual(ok([report({ died: true, ended: 1 }), report()], 'success'), [true]);
	assert.deepEqual(
		ok([report({ scenarios: [{ name: 'a', status: 'failed', error: 'x', at: 0 }] })], 'failure'),
		[false]
	);
	const broken: Scenario[] = Array.from({ length: 60 }, (_, i) => ({
		name: 'n' + i,
		status: 'failed',
		error: 'e|'.repeat(400),
		at: i
	}));
	const rows = targets.flatMap((t) =>
		[1, 2, 3].flatMap((n) =>
			toRows(t, [report({ device: 'd' + n, scenarios: broken })], {
				conclusion: 'failure',
				html_url: `https://github.com/${t.id}/` + 'x'.repeat(70)
			}).map((row) => ({ ...row, video: `https://films.example/${t.id}-${n}.mp4?v=abcdef1` }))
		)
	);
	const text = comment({ rows, sha: 'abcdef123', runUrl: 'u' });
	assert.ok(text.length <= 64000, String(text.length));
	// Every job keeps its log and every device its film in the tables, whatever was cut to fit.
	for (const t of targets) assert.ok(text.includes(`(https://github.com/${t.id}/x`), t.id);
	for (const row of rows) assert.ok(text.includes(row.video), row.video);
});

test('the comment counts problems once, and an unfinished job as no failure', async () => {
	const { comment, toRows } = await import('./publish.ts');
	const { targets } = await import('./matrix.ts');
	const report = (failed: boolean): Collected => ({
		started: 0,
		ended: 60000,
		device: 'd',
		screen: 's',
		version: '1',
		browser: 'chrome',
		scenarios: [
			{ name: 'page a', status: 'passed', at: 0 },
			...(failed
				? [{ name: 'layer b 390x844', status: 'failed' as const, error: 'Covered: x', at: 5000 }]
				: [])
		]
	});
	const [first, second, third] = targets.filter((t) => t.kind === 'desktop');
	const rows = [
		...toRows(first, [report(true)], { conclusion: 'failure' }),
		...toRows(second, [report(true)], { conclusion: 'failure' }),
		...toRows(third, [], { conclusion: 'cancelled' })
	];
	const text = comment({ rows, sha: 'abcdef123', runUrl: 'u' });
	assert.match(text, /## ❌ 1 problem on 2 of 2 finished jobs/);
	assert.match(text, /1 job did not finish/);
	assert.equal(text.match(/<b>layer b<\/b> at 390x844 · 2 devices/g)!.length, 1);
	assert.match(text, /⏹️ cancelled/);
});

test('the stand-in university accepts one password and keeps its answers to itself', async () => {
	const { university, USERNAME, PASSWORD } = await import('./university.ts');
	const ask = (url: string, login?: string) => {
		let status: number | undefined, body: { jwt: string } | undefined;
		const handled = university(
			{
				url,
				headers: login ? { authorization: 'Basic ' + Buffer.from(login).toString('base64') } : {}
			} as IncomingMessage,
			{
				writeHead: (s: number) => (status = s),
				end: (b: string) => (body = JSON.parse(b))
			} as unknown as ServerResponse
		);
		return { handled, status, body };
	};
	const jwt = '/relay/s3w.si.unimib.it/e3rest/api/login/jwt/new';
	assert.equal(ask('/login').handled, false);
	assert.equal(ask(jwt, USERNAME + ':no').status, 401);
	assert.equal(ask(jwt).status, 401);
	assert.match(ask(jwt, USERNAME + ':' + PASSWORD).body!.jwt, /\.ci$/);
	assert.equal(ask('/relay/elearning.unimib.it/login/index.php').status, 503);
});

test('a page that changed is noticed, one drawn a pixel off is not', async () => {
	const { difference, NOTICEABLE } = await import('./visual.ts');
	const page = (x: number, size = 100) => {
		const png = new PNG({ width: size, height: 100 });
		png.data.fill(255);
		for (let y = 20; y < 40; y++)
			for (let i = x; i < x + 30; i++) png.data.set([156, 13, 53, 255], 4 * (y * size + i));
		return PNG.sync.write(png);
	};
	assert.equal(difference(page(10), page(10)).share, 0);
	assert.ok(difference(page(10), page(11)).share < NOTICEABLE);
	const moved = difference(page(10), page(50));
	assert.ok(moved.share > 0.1);
	assert.equal(PNG.sync.read(moved.picture!).width, 100);
	assert.equal(difference(page(10), page(10, 90)).share, 1);
});

test('the comment lists the pages that changed, and says when there is nothing to compare', async () => {
	const { compare, looks } = await import('./publish.ts');
	const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
	const { tmpdir } = await import('node:os');
	const { join } = await import('node:path');
	const plain = (grey: number) => {
		const png = new PNG({ width: 40, height: 40 });
		for (let i = 0; i < png.data.length; i += 4) png.data.set([grey, grey, grey, 255], i);
		return PNG.sync.write(png);
	};
	const folder = mkdtempSync(join(tmpdir(), 'looks-'));
	const dir = join(folder, 'report-one', 'results', 'pages');
	mkdirSync(dir, { recursive: true });
	for (const name of ['same.png', 'other.png', 'new.png'])
		writeFileSync(join(dir, name), plain(200));
	const one = [{ id: 'one', browser: 'chrome', pictures: true }];
	const stored: Record<string, Buffer> = { 'one/same.png': plain(200), 'one/other.png': plain(20) };
	const seen = await compare(folder, async (path) => stored[path], one);
	assert.deepEqual([seen.known, seen.changed.map((c) => c.name)], [2, ['other.png']]);
	const text = looks(seen, (kind, at) => kind + ':' + at);
	assert.match(text, /1 of 2 pictures differ/);
	assert.match(text, /\| other \| chrome \| 100% \| \[before\]\(before:one\/other\.png\)/);
	assert.match(
		looks(await compare(folder, async () => undefined, one)),
		/no reference pictures yet/
	);
});
