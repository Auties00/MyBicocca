import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Device } from '../devices/device.ts';
import { openLeaving, UNLOADED } from './leftAtOnce.ts';

const PAGE = 'http://127.0.0.1:1/services?left=80';
const AWAY = 'http://127.0.0.1:1/__ci/blank?left=80';

/** A device whose `go` fails with `error` (or not), standing at `at` afterwards. */
function browser(error: Error | undefined, at: string) {
	const calls: string[] = [];
	const d = {
		call: async (name: string) => {
			calls.push(name);
			if (name === 'go' && error) throw error;
			return name === 'url' ? at : undefined;
		}
	} as unknown as Pick<Device, 'call'>;
	return { d, calls };
}

test('a page gone again before the driver saw its call come is opened as asked, and said', async () => {
	const notes: string[] = [];
	const { d } = browser(Error(`${UNLOADED}window.__ci.go (The driver answered that the document moved)`), AWAY);
	await openLeaving(d, PAGE, AWAY, (line) => notes.push(line));
	assert.equal(notes.length, 1);
	assert.match(notes[0]!, /left itself before the driver saw its call to open it come .*the browser stood at http:\/\/127\.0\.0\.1:1\/__ci\/blank\?left=80, as asked$/);
});

test('a call that worked asks nothing more', async () => {
	const { d, calls } = browser(undefined, AWAY);
	await openLeaving(d, PAGE, AWAY, () => assert.fail('a note'));
	assert.deepEqual(calls, ['go']);
});

test('the call\u2019s failure stays where the browser is elsewhere, or the call failed otherwise', async () => {
	const unloaded = Error(`${UNLOADED}window.__ci.go`);
	for (const [error, at] of [
		[unloaded, PAGE],
		[unloaded, 'http://127.0.0.1:1/login'],
		// An earlier round's away page is not this one's.
		[unloaded, 'http://127.0.0.1:1/__ci/blank?left=60'],
		[Error('window.__ci.go did not answer in 30000 ms'), AWAY],
		[Error('Safari is gone'), AWAY]
	] as const) {
		const { d } = browser(error, at);
		await assert.rejects(openLeaving(d, PAGE, AWAY, () => assert.fail('a note')), (e) => e === error);
	}
});
