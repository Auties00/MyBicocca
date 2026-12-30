// Folding Safari's bars before an audit: swiped, not measured, the screen's size as last measured in
// the device's orientation. No simulator: a stand-in device that records what reaches it.
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fold } from './bars.ts';
import { Mappings } from './device.ts';

function view(screens: [string, { width: number; height: number }][]) {
	const sent: string[] = [];
	const mappings = new Mappings();
	mappings.set('P 390x664', { offsetX: 0, offsetY: 60, pixelRatioX: 1, pixelRatioY: 1 } as never, true);
	mappings.set('P 390x720', { offsetX: 0, offsetY: 0, pixelRatioX: 1, pixelRatioY: 1 } as never);
	const d = {
		core: { state: { orientation: 'portrait' }, screens: new Map(screens), mappings },
		native: {
			browser: { execute: async (script: string, args: { fromY: number; toY: number }) => void sent.push(`${script} ${args.fromY}->${args.toY}`) },
			native: async () => {}
		},
		screenPoints: async () => {
			sent.push('screenPoints');
			return { screen: { width: 390, height: 844 }, bars: { top: 100, bottom: 80 } };
		}
	};
	return { d: d as unknown as Parameters<typeof fold>[0], sent, mappings };
}

test('the bars folded before an audit are swiped, not measured: no reading of the screen', async () => {
	const { d, sent, mappings } = view([['portrait', { width: 390, height: 844 }]]);
	assert.equal(await fold(d, false), true);
	assert.deepEqual(sent, ['mobile: dragFromToWithVelocity 565->270']);
	// The blank page's calibration stays for the next scenario; the guess for the folded page goes.
	assert.deepEqual([...mappings.keys()], ['P 390x664']);
});

test('a screen not measured yet in this orientation is measured once, and the scenario that checks the fold measures before and after', async () => {
	const first = view([['landscape', { width: 844, height: 390 }]]);
	await fold(first.d, false);
	assert.equal(first.sent.filter((s) => s === 'screenPoints').length, 1);
	const checked = view([['portrait', { width: 390, height: 844 }]]);
	await fold(checked.d);
	assert.equal(checked.sent.filter((s) => s === 'screenPoints').length, 2);
});
