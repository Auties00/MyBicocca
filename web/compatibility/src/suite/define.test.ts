import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Target } from '../config/schema.ts';
import type { Device } from '../devices/device.ts';
import { scenario, skip } from './context.ts';
import { browserHere, dealt, type Definition, lacking } from './define.ts';

const one = (name: string, more: Partial<Definition> = {}): Definition => ({ name, run: async () => {}, needs: {}, ...more });
const target = (part?: { index: number; of: number }) => ({ kind: 'android', part }) as unknown as Target;
const last = { last: () => true };

test('dealt out to parts, what asks about the machine is in each, and what runs last is the last of the last part', () => {
	const all = [one('start', { starts: true }), one('a'), one('empty', last), one('flags', { eachPart: true }), one('b'), one('c'), one('d')];
	const names = (part?: { index: number; of: number }, choice = {}) => {
		const { inTurn, last } = dealt(all, target(part), choice);
		return [...inTurn, ...last].map((each) => each.name).join(' ');
	};
	assert.equal(names(), 'start a flags b c d empty');
	assert.equal(names({ index: 1, of: 2 }), 'start a flags c');
	assert.equal(names({ index: 2, of: 2 }), 'start flags b d empty');
	// What an earlier wave told keeps its turn, so that the others stay in their part; what is not chosen has none.
	assert.equal(names({ index: 1, of: 2 }, { told: new Set(['a']) }), 'start flags c');
	assert.equal(names({ index: 2, of: 2 }, { told: new Set(['a', 'empty']) }), 'start flags b d');
	assert.equal(names({ index: 1, of: 2 }, { only: /^[bcd]$/ }), 'start b d');
	// One more at the end moves none before it.
	assert.deepEqual(dealt([...all, one('e')], target({ index: 1, of: 2 })).inTurn.slice(0, 4), dealt(all, target({ index: 1, of: 2 })).inTurn);
});

test('a device without the first thing a scenario needs is given its reason', () => {
	const device = (parts: object) => ({ info: { browser: 'chrome', system: 'Ubuntu 24.04' }, ...parts }) as unknown as Device;
	const needs = { window: browserHere('has no window to size'), key: 'No keys' };
	assert.equal(lacking({ needs }, device({})), 'chrome on Ubuntu 24.04 has no window to size');
	assert.equal(lacking({ needs }, device({ window: {} })), 'No keys');
	assert.equal(lacking({ needs }, device({ window: {}, key: () => {} })), undefined);
});

/** What must not compile: the type check fails where one of these does. */
export function refused() {
	// @ts-expect-error A skip without a reason.
	skip();
	// @ts-expect-error The same, said with nothing.
	skip('');
	// @ts-expect-error A scenario has its notes, not its test: it would run on after this.
	scenario('a', async (t) => t.skip());
	// @ts-expect-error A device may have no keys.
	scenario('b', async (_t, c) => c.device.key('Tab'));
	// @ts-expect-error Keys are needed, not a print.
	scenario('c', async (_t, c) => c.device.print(), { needs: { key: 'No keys' } });
	// @ts-expect-error A need without a reason.
	scenario('d', async () => {}, { needs: { key: undefined } });
	// @ts-expect-error The same, said with nothing.
	scenario('d', async () => {}, { needs: { key: '' } });
	scenario('e', async (_t, c) => c.device.key('Tab'), { needs: { key: 'No keys' } });
}
