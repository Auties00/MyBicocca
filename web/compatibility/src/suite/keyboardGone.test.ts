import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GOES_WITHIN_MS, keyboardGone } from './keyboardGone.ts';

/** A keyboard that goes by itself after `goes` ms, and how often it was put away by hand. */
function keyboard(goes: number) {
	let clock = 0;
	let hidden = 0;
	return {
		run: () =>
			keyboardGone(
				{ shown: async () => !hidden && clock < goes, hide: async () => void hidden++ },
				async (ms) => void (clock += ms),
				() => clock
			),
		hidden: () => hidden
	};
}

test('a keyboard on its way out is waited for, with no Back that would meet the dialog', async () => {
	const going = keyboard(1000);
	assert.equal(await going.run(), 'went');
	assert.equal(going.hidden(), 0);
});

test('a keyboard that stays is put away', async () => {
	const stays = keyboard(10 * GOES_WITHIN_MS);
	assert.equal(await stays.run(), 'put away');
	assert.equal(stays.hidden(), 1);
});
