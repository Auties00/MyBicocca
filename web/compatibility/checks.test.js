import { runInNewContext } from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { PNG } from 'pngjs';
import { bridge } from './bridge.js';
import { targets } from './matrix.js';
import { widths, check, inspectPage } from './checks.js';
import { locate, restored, orient } from './device.js';

test('all widths run exactly once per engine', () => {
	for (const browser of ['chromium', 'firefox', 'webkit']) {
		const shards = targets.filter((t) => t.kind === 'sweep' && t.browser === browser);
		assert.deepEqual(
			shards.flatMap((s) => widths(s.shard, s.count)),
			Array.from({ length: 3521 }, (_, i) => 320 + i)
		);
	}
});
test('unique jobs cover every generation and device family', () => {
	assert.equal(new Set(targets.map((t) => t.id)).size, targets.length);
	assert.ok(targets.length < 256);
	for (const version of [15, 16, 17, 18, 26, 27]) {
		const devices = targets
			.filter((t) => t.kind === 'ios' && parseInt(t.version) === version)
			.flatMap((t) => t.devices);
		assert.equal(devices.filter((d) => d.startsWith('iPhone')).length, 3);
		assert.equal(devices.filter((d) => d.startsWith('iPad')).length, 2);
	}
	for (const browser of ['chrome', 'firefox'])
		for (let api = 31; api <= 37; api++)
			assert.deepEqual(
				targets
					.filter((t) => parseInt(t.api) === api && t.browser === browser)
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
	]) {
		for (let dy = -2; dy <= 2; dy++)
			for (let dx = -3; dx <= 3; dx++)
				image.data.set([...color, 255], ((y + dy) * 100 + 50 + dx) * 4);
	}
	const point = locate(PNG.sync.write(image));
	assert.equal(point.x, 50);
	assert.equal(point.y, 50);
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
		contains: (node) => node === button
	};
	const viewport = { width: 320, height: 540, offsetTop: 0, offsetLeft: 0, scale: 1 };
	const document = {
		documentElement: { clientWidth: 320, scrollWidth: 320 },
		querySelector: () => button,
		elementFromPoint: () => button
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
	function button(offset) {
		const image = new PNG({ width: 120, height: 120 });
		if (offset !== null)
			for (let y = 50 + offset; y < 70 + offset; y++)
				image.data.fill(255, 4 * (120 * y + 30), 4 * (120 * y + 90));
		return PNG.sync.write(image);
	}
	assert.ok(restored(button(0), button(1)));
	assert.ok(!restored(button(0), button(4)));
	assert.ok(!restored(button(0), button(null)));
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
	const origin = 'http://127.0.0.1:' + server.address().port;
	const open = async (answer) => {
		const socket = new WebSocket(origin.replace('http', 'ws') + '/__ci', { origin });
		socket.on('message', (data) => answer(socket, JSON.parse(data)));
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
