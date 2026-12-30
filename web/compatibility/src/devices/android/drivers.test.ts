// The driver processes, with programs of this machine in a driver's place: one that is not there, one
// that ends at once, one that answers, and the Appium server ended and waited for.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { freePort } from '../../net.ts';

/** A server that answers any path, on the port its last argument names, and says so. */
const SERVER = "require('node:http').createServer((q, a) => a.end('{}')).listen(Number(process.argv.at(-1)), '127.0.0.1', () => console.log('driver listening'))";

let folder = '';
let drivers: typeof import('./drivers.ts');
before(async () => {
	folder = await mkdtemp(join(tmpdir(), 'drivers-'));
	// Read as the module loads: no Appium of this machine is asked or ended.
	process.env.APPIUM_PORT = String(await freePort());
	drivers = await import('./drivers.ts');
});
after(() => rm(folder, { recursive: true, force: true }));

test('a driver that is not there fails its start by name, and ends nothing else', async () => {
	const missing = join(folder, 'no-such-driver');
	await assert.rejects(drivers.serve(missing, [], await freePort(), 'chromedriver', join(folder, 'missing.log')), /^Error: chromedriver did not start: spawn .*ENOENT/);
});

test('a driver that ends at once fails its start, its last words in the log', async () => {
	const log = join(folder, 'ended.log');
	await assert.rejects(drivers.serve(process.execPath, ['-e', "console.error('no such port')"], await freePort(), 'geckodriver 0.35.0', log), (error: Error) => {
		assert.equal(error.message, `geckodriver 0.35.0 did not start (see ${log})`);
		return true;
	});
	assert.match(await readFile(log, 'utf8'), /no such port/);
});

test('a driver is there once it answers, what it prints in the log, and has gone once let go', async () => {
	const [port, log] = [await freePort(), join(folder, 'works.log')];
	let child: ChildProcess;
	{
		await using server = await drivers.serve(process.execPath, ['-e', SERVER, String(port)], port, 'chromedriver', log);
		child = server.process;
		assert.equal(server.port, port);
		assert.equal((await fetch(`http://127.0.0.1:${port}/status`)).status, 200);
		assert.match(await readFile(log, 'utf8'), /driver listening/);
	}
	assert.ok(child.exitCode !== null || child.signalCode !== null, 'it has ended');
	await assert.rejects(fetch(`http://127.0.0.1:${port}/status`));
});

test("Appium ended: its process is gone and its port free for the next one", async () => {
	const child = spawn(process.execPath, ['-e', SERVER, String(drivers.APPIUM.port)], { stdio: ['ignore', 'pipe', 'inherit'] });
	await new Promise((done) => child.stdout.once('data', done));
	const status = `http://${drivers.APPIUM.host}:${drivers.APPIUM.port}/status`;
	assert.equal((await fetch(status)).status, 200);
	const asked = performance.now();
	await drivers.stopAppium(child);
	assert.ok(performance.now() - asked < 14_000, 'at the first asking, not killed after 15 s');
	assert.ok(child.exitCode !== null || child.signalCode !== null, 'it has ended');
	await assert.rejects(fetch(status));
});
