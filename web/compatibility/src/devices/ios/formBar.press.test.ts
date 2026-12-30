// Safari 27's form bar left in the page's visible part (iPhone 17, iOS 27.2, CI run 52694629231): the control is
// marked above the bar and pressed there, and the report says so. Anything else over it, or too little of it free,
// is covered as before. The screen is drawn here from the page's marks and what lies over them.
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { MARKERS, type Band } from '../../page/contract.ts';
import { targets } from '../../config/matrix.ts';
import { internals } from './device.ts';
import { Token } from './lease.ts';
import type { IosTarget } from './versions.ts';

const found = targets.find((t) => t.id.startsWith('ios-27.2-phone-2'));
assert.ok(found, 'the iPhone the state was seen on');
const target = found as IosTarget;
const [WIDTH, HEIGHT, TOP, SCALE] = [402, 874, 62, 3];
const BAR = { y: 515, height: 49 };

const button = (name: string, x: number) => `<XCUIElementTypeButton type="XCUIElementTypeButton" name="${name}" label="${name}" visible="true" x="${x}" y="520" width="46" height="39"/>`;
const tree = (bar: boolean) =>
	`<XCUIElementTypeApplication type="XCUIElementTypeApplication" visible="true" x="0" y="0" width="402" height="874">` +
	`<XCUIElementTypeWebView type="XCUIElementTypeWebView" visible="true" x="0" y="0" width="402" height="874"></XCUIElementTypeWebView>` +
	(bar ? `<XCUIElementTypeToolbar type="XCUIElementTypeToolbar" label="Toolbar" visible="true" x="0" y="515" width="402" height="49">${button('Previous', 21)}${button('Next', 80)}${button('Done', 335)}</XCUIElementTypeToolbar>` : '') +
	`</XCUIElementTypeApplication>`;

/** A control `top` px down the page, 44 high, with `over` (points of the screen, top and bottom) drawn over it. */
function screen({ top = 420, visible = 511, bar = true, over = [] as [number, number][], learned = undefined as object[] | undefined }) {
	const core = new internals.Core(target, target.screen, { udid: 'UDID', version: '27.2', wda: '/wda' }, 'http://127.0.0.1:4000/__ci/blank', '/tmp/results');
	core.browser = { sessionId: 'S', getPageSource: async () => tree(bar) } as unknown as WebdriverIO.Browser;
	const device = new internals.IosDevice(core, { system: 'iOS 27.2', browser: 'Safari' } as never, () => true, new Token(), 'com.apple.mobilesafari');
	const viewport = { innerWidth: WIDTH, innerHeight: 649, devicePixelRatio: SCALE, visual: { offsetLeft: 0, offsetTop: 0, width: WIDTH, height: visible, scale: 1 }, scrollX: 0, scrollY: 28 };
	const rect = { x: 26, y: top, width: 350, height: 44 };
	const covers = [...over, ...(bar ? [[BAR.y, BAR.y + BAR.height] as [number, number]] : [])];
	let marks: number[] = [];
	// As the page's paint has it (page/seek.ts markPoints): whole, or around the middle of what shows of it.
	const paint = (how?: boolean | Band) => {
		const seen = how === true ? undefined : [Math.max(top, Array.isArray(how) ? how[0] : 0), Math.min(top + 44, Array.isArray(how) ? how[1] : visible)];
		const partly = !!seen && (seen[0] > top + 0.5 || seen[1] < top + 43.5);
		const middle = seen ? (seen[0] + seen[1]) / 2 : 0;
		const spread = seen ? Math.max(8, Math.min(22, (seen[1] - seen[0]) / 2 - 10)) : 0;
		return (marks = partly ? [middle - spread, middle, middle + spread] : [top + 4, top + 22, top + 40]);
	};
	const frame = async () => {
		const png = new PNG({ width: WIDTH * SCALE, height: HEIGHT * SCALE });
		png.data.fill(255);
		marks.forEach((down, colour) => {
			const [r, g, b] = [1, 3, 5].map((i) => parseInt(MARKERS[colour].slice(i, i + 2), 16));
			for (let y = Math.round((TOP + down - 6) * SCALE); y < (TOP + down + 6) * SCALE; y++) {
				if (covers.some(([from, to]) => y >= from * SCALE && y < to * SCALE)) continue;
				for (let x = 195 * SCALE; x < 207 * SCALE; x++) png.data.set([r, g, b, 255], (y * png.width + x) * 4);
			}
		});
		return { png: PNG.sync.write(png), scale: SCALE, size: { width: png.width, height: png.height } };
	};
	core.mappings.set = (_, mapping) => {
		learned?.push(mapping);
		return core.mappings;
	};
	Object.assign(device, {
		call: async (name: string, args: unknown[]) => {
			if (name === 'seek') return 'found';
			if (name === 'target') return { rect, viewport };
			if (name === 'paint') return paint(args[0] as boolean | Band | undefined);
			if (name === 'erase') return void (marks = []);
			if (name === 'liftFromBottom') return 0;
			return null;
		},
		frame,
		viewport: async () => viewport,
		// The page's place on the screen, where it is known: what a press then corrects.
		mapping: async () => learned && { offsetX: 0, offsetY: TOP, pixelRatioX: 1, pixelRatioY: 1 },
		answer: async () => [],
		keyboardShown: async () => bar,
		native: { native: async () => {}, browser: { findElements: async () => (bar ? [{ id: 'keys' }] : []), isElementDisplayed: async () => true, getElementRect: async () => ({ x: 0, y: 590, width: 402, height: 227 }) } }
	});
	return device;
}

const locate = (device: ReturnType<typeof screen>) => device.locate({ css: 'main button', text: 'Salva bozza' });

test("a control half under Safari's form bar is pressed above it, and the report says so", { timeout: 60_000 }, async () => {
	const device = screen({});
	const at = await locate(device);
	// About the middle of what is free, 420 to 453 px down the page (marks 8 px apart hide a part of each other).
	assert.ok(Math.abs(at.y / SCALE - TOP - 435.5) < 1.5, `pressed ${at.y / SCALE - TOP} px down the page`);
	assert.match(device.actionNotes().join(), /form bar over the page: Safari on iOS 27\.2 .*visual 511 at 0\).*from 33 of its 44 px down: main button "Salva bozza" pressed above it/);
});

test("a press above the bar doesn't move the page's place on the screen: the middle mark isn't the control's middle", { timeout: 60_000 }, async () => {
	const free: object[] = [];
	await locate(screen({ top: 300, learned: free }));
	assert.equal(free.length, 1, 'a control seen whole corrects it');
	const under: object[] = [];
	const device = screen({ learned: under });
	await locate(device);
	assert.match(device.actionNotes().join(), /pressed above it/);
	assert.deepEqual(under, []);
});

test('anything else over a control stays a failure', { timeout: 120_000 }, async (t) => {
	const cases: [string, Parameters<typeof screen>[0]][] = [
		['no form bar shows', { bar: false, over: [[515, 564]] }],
		["the visible part ends above the bar, as it should: what covers the control is not the bar's", { visible: 386, top: 330, over: [[425, 448]] }],
		['the bar, and something over the free part too', { over: [[482, 492]] }],
		['less than 24 px free above the bar', { top: 431 }]
	];
	for (const [what, how] of cases)
		await t.test(what, async () => {
			const device = screen(how);
			await assert.rejects(locate(device), /partly covered|no marker on the/);
			assert.deepEqual(device.actionNotes(), []);
		});
});
