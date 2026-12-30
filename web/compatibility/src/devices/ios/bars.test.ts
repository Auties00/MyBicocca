// Folding Safari's bars before an audit: swiped, not measured, the screen's size as last measured in
// the device's orientation; and the proof that Safari on iPad changed its tab bar. No simulator: a stand-in
// device that records what reaches it, and a stand-in for simctl that keeps the defaults written.
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Simctl } from 'node-simctl';
import { fold, place, prepareBars } from './bars.ts';
import { Mappings } from './device.ts';
import { Token } from './lease.ts';
import type { IosTarget } from './versions.ts';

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

const BLANK = 'http://127.0.0.1:4000/__ci/blank';

/** An iPad's Safari that keeps the layout written, its top bars as high as `heights` says for each with two tabs open. */
function ipad(t: TestContext, heights: { top: number; compact: number }, bars: 'top' | 'compact') {
	const target = { kind: 'ios', id: 'ios-18.6-tablet', browser: 'safari', version: '18.6', family: 'tablet', device: 'iPad (A16)', screen: { text: 1, dark: false, turned: false, bars } } as IosTarget;
	const defaults = new Map<string, string>();
	const SEPARATE = 'EnableStandaloneTabBar';
	defaults.set(SEPARATE, bars === 'top' ? '1' : '0');
	t.mock.method(Simctl.prototype, 'exec', async (command: string, { args }: { args: string[] }) => {
		if (command === 'get_app_container') return { stdout: '/data/Safari\n', stderr: '' };
		const [, tool, verb, , key, , value] = args;
		if (command === 'spawn' && tool === 'defaults') {
			if (verb === 'write') defaults.set(key, value === 'YES' ? '1' : '0');
			return { stdout: `${defaults.get(key) ?? ''}\n`, stderr: '' };
		}
		return { stdout: '', stderr: '' };
	});
	let tabs = [{ url: BLANK }];
	const layout = () => (defaults.get(SEPARATE) === '1' ? 'top' : 'compact');
	const d = {
		core: { target, configured: target, screen: target.screen, blank: BLANK, bundle: 'com.apple.mobilesafari', sim: { udid: 'UDID', version: '18.6' }, state: { orientation: 'portrait', bars }, mappings: new Mappings() },
		token: new Token(),
		doc: async () => ({ url: BLANK }),
		reopenNow: async () => void (tabs = [{ url: BLANK }]),
		sim: () => ({ openUrl: async (url: string) => void tabs.push({ url }) }),
		contexts: async () => tabs,
		screenPoints: async () => ({ bars: { top: tabs.length > 1 ? heights[layout()] : heights.compact, bottom: 20 } })
	} as unknown as Parameters<typeof place>[0];
	return { d, layout, tabs: () => tabs.length };
}

// Safari can keep the value written and draw the layout it had: only the two heights tell.
test("Safari's tab bar on an iPad is moved only once its height with two tabs changed by the row of tabs", async (t) => {
	const moved = ipad(t, { top: 113, compact: 74 }, 'top');
	await place(moved.d, 'compact');
	assert.deepEqual([moved.layout(), moved.d.core.state.bars, moved.tabs()], ['compact', 'compact', 1]);
	const back = ipad(t, { top: 113, compact: 74 }, 'compact');
	await place(back.d, 'top');
	assert.equal(back.layout(), 'top');
	await assert.rejects(place(ipad(t, { top: 113, compact: 113 }, 'top').d, 'compact'), /did not change its tab bar to compact: with two tabs open the top bars are 113 points with compact and 113 with top/);
	await assert.rejects(place(ipad(t, { top: 74, compact: 74 }, 'compact').d, 'top'), /did not change its tab bar to top/);
	await assert.rejects(place(ipad(t, { top: 113, compact: 94 }, 'top').d, 'compact'), /a row of 20 points or more/, 'less than a row of tabs');
});

test("the configuration's tab bar on an iPad is proven at launch against the other layout, and stands after", async (t) => {
	for (const where of ['top', 'compact'] as const) {
		const proven = ipad(t, { top: 113, compact: 74 }, where);
		await prepareBars(proven.d);
		assert.deepEqual([proven.layout(), proven.tabs()], [where, 1]);
		await assert.rejects(prepareBars(ipad(t, { top: 74, compact: 74 }, where).d), new RegExp(`did not change its tab bar to ${where}`));
	}
});
