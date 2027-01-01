import '../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NotPressable, PressCovered, type Device } from '../devices/device.ts';
import { messageOf } from '../errors.ts';
import { pressShowing } from './playerControls.ts';

/** A player whose press fails with `errors`, one after the other; its controls have stepped aside after each, unless `there`. */
const player = (errors: Error[], there = false) => {
	const did: string[] = [];
	let aside = false;
	const d = {
		info: { platform: 'android' },
		call: async (name: string) => (name === 'pressMeets' ? (aside ? 'picture' : 'control') : { innerWidth: 400, innerHeight: 200, devicePixelRatio: 2 }),
		swipe: async (at: { x: number; y: number }) => {
			did.push(`tap ${at.x},${at.y}`);
			aside = false;
		},
		press: async () => {
			did.push('press');
			const error = errors.shift();
			aside = !!error && !there;
			if (error) throw error;
		}
	} as unknown as Device;
	return { did, press: () => pressShowing({ diagnostic: () => {} }, d, '#pause') };
};

const AGAIN = ['press', 'tap 400,100', 'press'];

test("controls that stepped aside during the press are brought back by one tap, and pressed again", async () => {
	for (const stepped of [
		new PressCovered('in other words', 'div.surface'),
		new NotPressable('in other words', 'missing', 'button#pause: pointer-events none'),
		Error("in other words; after a finger's scroll", { cause: new NotPressable('in other words', 'missing', 'button#pause: pointer-events none') })
	]) {
		const { did, press } = player([stepped]);
		await press();
		assert.deepEqual(did, AGAIN, messageOf(stepped));
	}
});

test('anything else over the control, controls still there, and a second failure fail the press', async () => {
	for (const other of [new PressCovered('in other words', 'div.bar'), new NotPressable('in other words', 'disabled'), Error('the page says a press where it is marked meets div.surface')]) {
		const { did, press } = player([other]);
		await assert.rejects(press(), other);
		assert.deepEqual(did, ['press']);
	}
	const stepped = () => new PressCovered('in other words', 'div.surface');
	const still = player([stepped()], true);
	await assert.rejects(still.press(), PressCovered);
	assert.deepEqual(still.did, ['press']);
	const twice = player([stepped(), stepped()]);
	await assert.rejects(twice.press(), PressCovered);
	assert.deepEqual(twice.did, AGAIN);
});
