import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeviceDied, type Device } from '../devices/device.ts';
import type { Site } from '../site/contract.ts';
import { onLesson } from './layers.ts';
import { videoVerdict } from './videoHere.ts';

const gaveUp = { text: 'Impossibile caricare il video. Riprova', code: 3, message: 'OnError' };

test("a lesson the device cannot decode is skipped, a lesson it could play fails as the app's", () => {
	// As Firefox 162 on the Android 17 emulator: the clip fails to decode too.
	const skipped = videoVerdict(gaveUp, { decoded: false, code: 3, message: 'OnError', events: [] }, { decoded: false, code: 3, message: 'OnError', events: ['3 ms loadedmetadata', '59 ms error'] });
	assert.ok(skipped && 'skip' in skipped, JSON.stringify(skipped));
	assert.match(skipped.skip, /^Video can't play here: .*media error 3 "OnError"/);
	// The clip decodes: the player's failure is ours.
	const ours = videoVerdict(gaveUp, { decoded: true, code: null, message: '', events: [] }, { decoded: true, code: null, message: '', events: ['2 ms loadedmetadata', '151 ms loadeddata'] });
	assert.ok(ours && 'ours' in ours, JSON.stringify(ours));
	assert.match(ours.ours, /a bare clip of the stream's own encoding decodes here/);
	// It fails beside the player but plays without it: the app holds the decoders, ours.
	const held = videoVerdict(gaveUp, { decoded: false, code: 3, message: 'OnError', events: [] }, { decoded: true, code: null, message: '', events: [] });
	assert.ok(held && 'ours' in held && /beside the player: media error 3/.test(held.ours), JSON.stringify(held));
});

test('the clip alone lets the device off, never a player that gave up for the network or its source', () => {
	// The player's element may hold no error by the time the page is asked (Firefox 162, API 37): the clip decides.
	const none = videoVerdict({ ...gaveUp, code: null, message: '' }, undefined, { decoded: false, code: 3, message: 'OnError', events: ['59 ms error'] });
	assert.ok(none && 'skip' in none, JSON.stringify(none));
	assert.ok('ours' in videoVerdict({ ...gaveUp, code: null, message: '' }, undefined, { decoded: true, code: null, message: '', events: [] })!);
	// A network or source error is never the device's.
	for (const code of [1, 2, 4]) {
		const v = videoVerdict({ ...gaveUp, code }, undefined, { decoded: false, code: 3, message: '', events: [] });
		assert.ok(v && 'ours' in v, `player error ${code}: ${JSON.stringify(v)}`);
	}
	// The clip failing otherwise, or giving no frame in time, is not a decode error either.
	for (const code of [2, 4, null]) {
		const v = videoVerdict(gaveUp, undefined, { decoded: false, code, message: '', events: ['nothing within 10 s'] });
		assert.ok(v && 'ours' in v, `clip error ${code}: ${JSON.stringify(v)}`);
	}
	// A decode error with no clip tried is no proof either.
	assert.ok('ours' in videoVerdict(gaveUp)!);
	// Where the player has not given up, the step's own failure stands.
	assert.equal(videoVerdict(null), undefined);
});

/** A device whose player says `saying`, one after the other, the last one again and again; what it was asked. */
function player(...saying: ({ text: string; code: number | null; message: string } | null)[]) {
	const asked: string[] = [];
	const d = {
		call: async (name: string) => {
			asked.push(name);
			return saying.length > 1 ? saying.shift() : saying[0];
		}
	} as unknown as Device;
	return { asked, lesson: (steps: () => Promise<void>, wait?: number) => onLesson(d, {} as Site, 'elearning/5101/video/510131', steps, wait) };
}
const missing = async () => {
	throw Error('the full-screen button: missing');
};

test('steps on a lesson that fail while the player starts its stream again wait for it to give up', async () => {
	// The network's error, which no clip is asked for: the app's, said with the step's own failure.
	const { asked, lesson } = player(null, null, null, { ...gaveUp, code: 2, message: '' });
	await assert.rejects(lesson(missing), /^Error: the full-screen button: missing; the player gave up .*media error 2.*not a decode error/);
	assert.equal(asked.length, 5);
});

test('a browser that dies while the player is asked is said as that', async () => {
	const died = new DeviceDied('the browser died');
	const d = { call: async () => Promise.reject(died) } as unknown as Device;
	await assert.rejects(onLesson(d, {} as Site, 'services', missing), (error) => error === died);
});

test('a player that does not give up leaves the failure as it is, and steps that pass ask nothing', async () => {
	await assert.rejects(player(null).lesson(missing, 300), /^Error: the full-screen button: missing$/);
	const { asked, lesson } = player(gaveUp);
	await lesson(async () => {});
	assert.deepEqual(asked, []);
});
