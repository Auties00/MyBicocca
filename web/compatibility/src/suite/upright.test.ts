import '../jumpingClock.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { targets } from '../config/matrix.ts';
import type { Screen, Target } from '../config/schema.ts';
import type { Device } from '../devices/device.ts';
import { staysUpright, turnedAndBack } from './upright.ts';

const screensOf = (t: Target): (Screen | undefined)[] => ('screens' in t ? t.screens : 'screen' in t ? [t.screen] : [undefined]);

test('a phone, a closed foldable and an iPhone stay upright; a tablet, an unfolded foldable, an iPad and a desktop turn', () => {
	const one = (kind: string, family: string, posture?: string) =>
		staysUpright({ kind, family } as Target, { posture } as Screen);
	assert.equal(one('android', 'phone'), true);
	assert.equal(one('android', 'foldable', 'closed'), true);
	assert.equal(one('android', 'foldable', 'half'), false);
	assert.equal(one('android', 'foldable', 'open'), false);
	assert.equal(one('android', 'tablet'), false);
	assert.equal(one('ios', 'phone'), true);
	assert.equal(one('ios', 'tablet'), false);
	assert.equal(staysUpright({ kind: 'desktop' } as Target), false);
});

test('a phone turned and turned back shows the message only while it is turned', async () => {
	/** A phone that tells of the message as `shows` says for each way it is held. */
	const turning = async (shows: (held: string) => boolean) => {
		const held = ['portrait'];
		const visual = { offsetLeft: 0, offsetTop: 0, width: 390, height: 844, scale: 1 };
		const call = async (name: string) => {
			if (name === 'viewport') return { innerWidth: 390, innerHeight: 844, visual };
			const marked = shows(held.at(-1)!);
			return { marked, message: marked, role: 'alertdialog', words: 'Gira il telefono', fills: true, through: [], reachable: [], focusOutside: null, screen: 'made up', window: [844, 390] };
		};
		await turnedAndBack({ info: {}, call, orientation: { set: async (to: string) => void held.push(to) } } as unknown as Device, 'the PIN dialog open');
		return held;
	};
	assert.deepEqual(await turning((held) => held === 'landscape'), ['portrait', 'landscape', 'portrait']);
	await assert.rejects(turning(() => false), /^Error: turned with the PIN dialog open: the page does not say it is turned/);
	await assert.rejects(turning(() => true), /^Error: turned back with the PIN dialog open: the message to turn the phone shows/);
});

test('no screen the suite keeps upright is configured turned, the in-app views included', () => {
	const turned = targets.flatMap((t) => screensOf(t).filter((s) => s?.turned && staysUpright(t, s)).map(() => t.id));
	assert.deepEqual(turned, []);
	const views = targets.filter((t) => t.kind === 'android' && (t.browser === 'webview' || t.browser === 'customtabs'));
	assert.ok(views.length > 0, 'the in-app views are in the matrix');
	for (const t of views) for (const s of screensOf(t)) assert.ok(staysUpright(t, s) && !s?.turned, `${t.id} is upright`);
});
