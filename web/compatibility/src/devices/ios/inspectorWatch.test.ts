// The list of the web views that Appium gives no answer to: a WebDriverAgent that has ended, or another app in front.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { DeviceDied } from '../device.ts';
import { inFront, whileListed, type InFront } from './inspectorWatch.ts';

const never = () => new Promise<string[]>(() => {});
const app = 'com.apple.mobilesafari';

test('WebDriverAgent is asked for the app in front, and one that has ended or does not answer is told apart', { timeout: 30_000 }, async () => {
	const asked: string[] = [];
	const server = createServer((request, response) => {
		asked.push(`${request.method} ${request.url}`);
		response.end(JSON.stringify({ value: asked.length === 1 ? { bundleId: 'com.apple.springboard' } : null }));
	}).listen(0, '127.0.0.1');
	await once(server, 'listening');
	const { port } = server.address() as AddressInfo;
	assert.deepEqual(await inFront(port), { app: 'com.apple.springboard' });
	assert.equal(await inFront(port), 'busy');
	assert.deepEqual(asked, ['GET /wda/activeAppInfo', 'GET /wda/activeAppInfo']);
	server.close();
	server.closeAllConnections();
	await once(server, 'close');
	assert.equal(await inFront(port), 'gone');
});

test('a list that comes in time asks nothing, and its error is its own', async () => {
	const watch = { app, look: () => assert.fail('asked'), behind: () => assert.fail('brought back'), late: 200 };
	assert.deepEqual(await whileListed(async () => ['WEBVIEW_1.1'], watch), ['WEBVIEW_1.1']);
	await assert.rejects(whileListed(() => Promise.reject(Error('no such session')), watch), /no such session/);
});

test('a WebDriverAgent gone at two looks in a row is the browser’s death; one late or gone once is waited for', { timeout: 10_000 }, async () => {
	const looks = (...seen: InFront[]) => ({ app, look: async () => (seen.length > 1 ? seen.shift()! : seen[0]!), behind: async () => assert.fail('brought back'), late: 20 });
	await assert.rejects(whileListed(never, looks('busy', 'gone')), (error: Error) => error instanceof DeviceDied && /WebDriverAgent has ended/.test(error.message));
	const slow = () => delay(300, ['WEBVIEW_1.1']);
	assert.deepEqual(await whileListed(slow, looks('gone', 'busy', 'gone', { app })), ['WEBVIEW_1.1']);
});

test('another app in front is told once, and the list then waited for', { timeout: 10_000 }, async () => {
	const told: string[] = [];
	let answer = (_: string[]) => {};
	const list = () => new Promise<string[]>((resolve) => (answer = resolve));
	const watch = {
		app,
		look: async () => ({ app: 'com.apple.springboard' }),
		behind: async (other: string) => {
			told.push(other);
			setTimeout(() => answer(['WEBVIEW_1.1']), 100);
		},
		late: 20
	};
	assert.deepEqual(await whileListed(list, watch), ['WEBVIEW_1.1']);
	assert.deepEqual(told, ['com.apple.springboard']);
});
