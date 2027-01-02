import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Abandoned } from '../../core/lease.ts';
import { compareDumps, configuration, windowState } from './dumps.ts';

/** A message as Android writes it, by field numbers alone: a number is a varint, a text and a message go by their length. */
function message(...fields: [number, number | string | Buffer | { float: number }][]): Buffer {
	const varint = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...varint(Math.floor(n / 128))]);
	return Buffer.concat(
		fields.map(([field, value]) => {
			if (typeof value === 'number') return Buffer.from([...varint(field * 8), ...varint(value)]);
			if (typeof value === 'object' && 'float' in value) {
				const bytes = Buffer.alloc(4);
				bytes.writeFloatLE(value.float);
				return Buffer.concat([Buffer.from(varint(field * 8 + 5)), bytes]);
			}
			const bytes = Buffer.from(value);
			return Buffer.concat([Buffer.from([...varint(field * 8 + 2), ...varint(bytes.length)]), bytes]);
		})
	);
}
/** The root with its displays, as Android 12 and later nest them; fields nobody reads among them. */
const root = (...displays: Buffer[]) => message([1, message([3, 1], ...displays.map((display): [number, Buffer] => [5, message([2, message([3, 1])], [3, display])]))]);

test('the app in front and the rotation, where each level writes them; a zero is not written', () => {
	const old = (...rotation: [number, number][]) => message([1, 'policy'], [4, 'org.mozilla.firefox/org.mozilla.fenix.HomeActivity'], ...rotation, [8, 5]);
	assert.deepEqual(windowState(old([7, 1]), 28), { front: 'org.mozilla.firefox', rotation: 1 });
	assert.deepEqual(windowState(old(), 30), { front: 'org.mozilla.firefox', rotation: 0 });
	// A foldable's other display beside the default one, whose id, 0, is not written either.
	const now = message([2, root(message([2, 3], [33, message([1, 2])]), message([10, 'info'], [33, message([1, 3], [2, 1])]))], [4, 'com.android.chrome/.Main']);
	assert.deepEqual(windowState(now, 34), { front: 'com.android.chrome', rotation: 3 });
	assert.deepEqual(windowState(message([2, root(message([33, message([2, 1])]))]), 36), { front: undefined, rotation: 0 });
	// Nothing where it is looked for: not an upright screen.
	assert.deepEqual(windowState(message([2, root(message([10, 'info']))], [7, 1]), 37), { front: undefined, rotation: undefined });
});

/**
 * What `am get-config --proto` wrote, byte for byte, on emulators of two levels (run 53288161282): as they started, light
 * at 440 dpi, and set to dark, text at 130 % and 400 dpi.
 */
const WRITTEN = {
	31: {
		start: 'CmQKWg0AAIA/ELYCGIQCogEFZW4tVVMo4oKAgAEwBTgDQAJIAVABWAFgAnARiAGIA5ABuAOaAR0KCRCIARi4CCCgERABIgYYuAggpBIqBhi4CCCkEmgBeIgDgAHuBRAfGJgQILgI',
		set: 'CmQKWg1mZqY/ELYCGIQCogEFZW4tVVMo4oKAgAEwBTgDQAJIAVABWAFgAnAhiAGwA5ABkAOaAR0KCRCIARi4CCCgERABIgYYuAggpBIqBhi4CCCkEmgBeLADgAG5BhAfGJgQILgI'
	},
	35: {
		start: 'CmEKVw0AAIA/ELYCGIQCogEFZW4tVVMo4oKAgAEwBTgDQAJIAVABWAFgAnARiAGJA5ABuAOaARoKBhi4CCCkEhABIgYYuAggpBIqBhi4CCCkEmgBeIkDgAHTBhAjGKQSILgI',
		set: 'CmEKVw1mZqY/ELYCGIQCogEFZW4tVVMo4oKAgAEwBTgDQAJIAVABWAFgAnAhiAGwA5ABkAOaARoKBhikEiC4CBABIgYYpBIguAgqBhikEiC4CGgCeKgHgAGwAxAjGKQSILgI'
	}
};

test('the configuration: the night, the size of the text and the density, from what Android wrote', () => {
	for (const [api, { start, set }] of Object.entries(WRITTEN)) {
		assert.deepEqual(configuration(Buffer.from(start, 'base64')), { night: false, fontScale: 1, densityDpi: 440 }, api);
		assert.deepEqual(configuration(Buffer.from(set, 'base64')), { night: true, fontScale: Math.fround(1.3), densityDpi: 400 }, api);
	}
	// Neither of the two bits for the night.
	assert.equal(configuration(message([1, message([1, message([14, 1])])]))?.night, undefined);
	assert.equal(configuration(Buffer.alloc(0)), undefined);
});

/** A phone whose texts say: Chrome in front, upright, light, text at 130 %, 440 dpi. */
const phone = (dumps: { window: Buffer | Error; config: Buffer | Error }) => ({
	api: async () => 34,
	rotation: async () => 0,
	getSetting: async () => '1.3',
	sh: async ([program, what]: string[]) => (program === 'cmd' ? 'Night mode: no\n' : what === 'density' ? 'Physical density: 420\nOverride density: 440\n' : '  topResumedActivity=ActivityRecord{1f u0 com.android.chrome/.Main t9}'),
	bytes: async ([program]: string[]) => {
		const dump = program === 'am' ? dumps.config : dumps.window;
		if (dump instanceof Error) throw dump;
		return dump;
	}
});
const LIGHT = message([1, message([1, message([1, { float: 1.3 }], [14, 0x11], [18, 440])], [2, 34])]);

test('both answers are said side by side, a difference by name; nothing fails on a dump that cannot be read', async () => {
	const lines: string[] = [];
	const say = (line: string) => void lines.push(line);
	const same = message([2, root(message([33, message([2, 1])]))], [4, 'com.android.chrome/.Main']);
	await compareDumps(phone({ window: same, config: LIGHT }), 'at the start', say);
	const other = message([2, root(message([33, message([1, 1])]))], [4, 'com.android.settings/.Main']);
	await compareDumps(phone({ window: other, config: Error('am: no such option\nusage') }), 'turned', say);
	assert.deepEqual(lines, [
		'Dumps compared, at the start, API 34: front com.android.chrome; rotation 0; night no; text 1.3; density 440',
		'Dumps compared, turned, API 34: front DIFFERS: text com.android.chrome, protobuf com.android.settings; rotation DIFFERS: text 0, protobuf 1; ' +
			'night DIFFERS: text no, protobuf unread (am: no such option); text DIFFERS: text 1.3, protobuf unread (am: no such option); density DIFFERS: text 440, protobuf unread (am: no such option)'
	]);
	await assert.rejects(compareDumps(phone({ window: new Abandoned('given up'), config: LIGHT }), 'x', say), Abandoned);
});
