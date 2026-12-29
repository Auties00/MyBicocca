import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layers } from '../config/scenarios.ts';
import type { Device } from '../devices/device.ts';
import { cameraRefused, opensScanner } from './layers.ts';

const said: string[] = [];
const say = (line: string) => void said.push(line);

/** A device whose browser asks for the camera at its `asks`-th look, or never. */
function device({ camera = true, asks, declines = true }: { camera?: boolean; asks?: number; declines?: boolean }) {
	const did: string[] = [];
	const popups = {
		answer: async () => (did.push('answered every question'), []),
		windows: async () => [],
		...(declines && { refuseCamera: async () => did.push('looked') === asks })
	};
	const d = { popups, call: async (name: string) => (did.length ? assert.fail(name) : camera) } as unknown as Device;
	return { d, did };
}

test('the camera question is waited for, declined once, and no other question is answered', async () => {
	const { d, did } = device({ asks: 2 });
	assert.equal(await cameraRefused(d, say), true);
	assert.deepEqual(did, ['looked', 'looked']);
	assert.deepEqual(said.splice(0), ["The browser's camera question came over the scanner: declined"]);
});

test('a browser that does not ask is waited for only so long, and the scenario goes on', async () => {
	const { d, did } = device({});
	assert.equal(await cameraRefused(d, say, 500), false);
	assert.ok(did.length >= 2 && did.length <= 3, String(did.length));
	assert.deepEqual(said.splice(0), ['The browser did not ask for the camera in 0.5 s']);
});

test('nothing is looked for without a camera, or where the question is kept from coming', async () => {
	for (const one of [device({ camera: false }), device({ declines: false })]) {
		assert.equal(await cameraRefused(one.d, say), false);
		assert.deepEqual(one.did, []);
	}
	assert.equal(await cameraRefused({ call: async () => assert.fail('asked') } as unknown as Device, say), false);
	assert.deepEqual(said, []);
});

test('the layers that open the scanner', () => {
	assert.deepEqual(layers.filter(opensScanner).map((l) => l.name), ['scanner', 'coffeecapp-dispenser']);
});
