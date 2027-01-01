import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { shot } from './fixtures/shot.ts';
import type { DeviceInfo } from '../device.ts';
import { internals } from './device.ts';
import { Token } from './lease.ts';
import { fingerLost, MOST_LOST } from './lostFinger.ts';
import type { IosTarget } from './versions.ts';

/** As `log show --style ndjson` says it, with what `fingerLost` does not read left out. */
const line = (at: string, eventMessage: string) => JSON.stringify({ messageType: 'Default', category: 'TouchEvents', timestamp: `2026-12-29 ${at}+0100`, eventMessage });
// ios-26.5-tablet-2 on another Mac: "Continua" pressed, its lift lost.
const DROPPED = line('15:03:27.382488', "didn't see a previous touch down or range-in event for pathIndex:2; skipping event");
const ENDED = line('15:03:27.543533', 'canceling paths contacts: [pathIndex: 2; touchIdentifier: 1033; touching; locked]');
const END = '{"count":2,"finished":1}';
const from = Date.parse('2026-12-29T14:03:27.300Z');
const to = Date.parse('2026-12-29T14:03:28.100Z');

test("a finger the simulator lost: its lift dropped, then its touch ended, both within the press's time", () => {
	assert.equal(fingerLost([DROPPED, DROPPED, ENDED, END].join('\n'), from, to), true);
	assert.equal(fingerLost([DROPPED, END].join('\n'), from, to), false, 'one line');
	assert.equal(fingerLost([ENDED, END].join('\n'), from, to), false, 'the other');
	assert.equal(fingerLost([ENDED, DROPPED, END].join('\n'), from, to), false, 'the touch ended for another reason');
	assert.equal(fingerLost([DROPPED, ENDED, END].join('\n'), from + 200, to), false, "an earlier press's drop");
	assert.equal(fingerLost([DROPPED, ENDED, END].join('\n'), from, from + 150), false, 'after the press');
	for (const log of ['', END, 'getpwuid_r did not find a match for uid 501\n{"timestamp":']) assert.equal(fingerLost(log, from, to), false);
});

const target: IosTarget = {
	kind: 'ios',
	id: 'ios-26.0-tablet-1',
	runner: 'macos-26',
	reportOnly: false,
	browser: 'safari',
	version: '26.0',
	family: 'tablet',
	device: 'iPad Air 11-inch (M3)',
	screen: { text: 1, dark: false, turned: false, bars: undefined }
};
const info: DeviceInfo = { platform: 'ios', browser: 'safari', browserVersion: '26.0', system: 'iOS 26.0', device: 'iPad', screen: '', touch: true };

/** A device whose taps the browser cancels, until the tap `clicks` (none: never); `log` is what the simulator says of the last, at its time; `mute`: the page gives no answer after it. */
function pressed({ log, clicks, after = {}, mute = false }: { log: (now: string) => string; clicks?: number; after?: object; mute?: boolean }) {
	const core = new internals.Core(target, target.screen, { udid: 'UDID', version: '26.0', wda: '/wda' }, 'http://127.0.0.1:4000/__ci/blank', '/tmp/results');
	let taps = 0;
	let tapped = '';
	let logged = false;
	core.browser = {
		sessionId: 'S',
		execute: async () => {
			taps++;
			tapped = new Date().toISOString().replace('T', ' ').replace('Z', '000+0000');
		}
	} as unknown as WebdriverIO.Browser;
	Object.assign(core, {
		touchLog: async () => {
			logged = true;
			return log(tapped);
		}
	});
	const device = new internals.IosDevice(core, info, () => true, new Token(), 'com.apple.mobilesafari');
	const seen = () => {
		if (logged && mute) throw Error('no answer');
		const click = taps === clicks;
		return { doc: 'a', down: 'BUTTON "Attivo"', up: click ? 'BUTTON "Attivo"' : null, cancelled: !click, click: click ? 'BUTTON "Attivo"' : null, held: 0, ...(logged ? after : {}) };
	};
	Object.assign(device, {
		mark: async () => ({ at: { x: 10, y: 10 }, scale: 2 }),
		snapshot: async () => {},
		script: async () => ({}),
		viewport: async () => ({ visual: { height: 600 } }),
		frame: async () => shot(new PNG({ width: 2, height: 2 })),
		call: async (name: string) => (name === 'pressArm' ? ((logged = false), 'a') : seen())
	});
	return { core, device, press: () => device.press({ css: 'button', text: 'Attivo' }), taps: () => taps };
}
const both = (now: string) => [`{"timestamp":"${now}","eventMessage":"didn't see a previous touch down or range-in event"}`, `{"timestamp":"${now}","eventMessage":"canceling paths contacts"}`].join('\n');
const CANCELLED = /the browser cancelled the press/;

test('its press is made once more, and said; a second loss fails', async () => {
	const one = pressed({ log: both, clicks: 2 });
	await one.press();
	assert.equal(one.taps(), 2);
	assert.match(one.device.actionNotes!().join('\n'), /the simulator lost the finger's lift by its own log, pressed once more \(1 of at most 3 in this job\)/);
	assert.deepEqual([one.device.events!(), one.device.events!()], [[{ event: 'pressed-again', why: 'lost-finger' }], []], 'taken once');
	const two = pressed({ log: both });
	await assert.rejects(two.press(), CANCELLED);
	assert.equal(two.taps(), 2);
});

test('any other cancelled press stays red: no such lines, no log, an earlier press\'s lines, a page that gives no answer, or a lift or click that came after all', async () => {
	const silent = pressed({ log: () => END, clicks: 2 });
	const unread = pressed({
		log: () => {
			throw Error('no log');
		},
		clicks: 2
	});
	const clicked = pressed({ log: both, clicks: 2, after: { click: 'BUTTON "Attivo"' } });
	const lifted = pressed({ log: both, clicks: 2, after: { up: 'BUTTON "Attivo"' } });
	const early = pressed({ log: () => both(new Date(Date.now() - 10_000).toISOString()), clicks: 2 });
	const mute = pressed({ log: both, clicks: 2, mute: true });
	const gone = pressed({ log: both, clicks: 2, after: { doc: 'b' } });
	for (const one of [silent, unread, early, mute, clicked, lifted, gone]) {
		await assert.rejects(one.press(), CANCELLED);
		assert.equal(one.taps(), 1);
		assert.equal(one.core.lostFingers, 0);
	}
});

test('past the count of one job it stays red', async () => {
	const one = pressed({ log: both, clicks: 2 });
	one.core.lostFingers = MOST_LOST;
	await assert.rejects(one.press(), CANCELLED);
	assert.equal(one.taps(), 1);
	// Each fresh start of Safari for a keyboard allows one more.
	const more = pressed({ log: both, clicks: 2 });
	more.core.lostFingers = MOST_LOST;
	more.core.afresh = 1;
	await more.press();
	assert.equal(more.core.lostFingers, MOST_LOST + 1);
});
