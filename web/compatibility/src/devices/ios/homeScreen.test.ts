// The web app added to the Home Screen, against a stand-in Safari.
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IDLE_WAIT } from './capabilities.ts';
import { addToHomeScreen } from './ui.ts';

test('the form that adds the web app is waited for, as it slides in, and its icon as long as XCTest does by itself', async () => {
	let looks = 0;
	const done: string[] = [];
	const browser = {
		execute: async (command: string) => void done.push(command),
		updateSettings: async (settings: { defaultActiveApplication: string; waitForIdleTimeout: number }) =>
			void done.push(`${settings.defaultActiveApplication} ${settings.waitForIdleTimeout} s`),
		findElements: async (_using: string, predicate: string) => {
			const found = ['Share', 'Add to Home Screen', 'Add', 'MyBicocca'].find((label) => predicate.includes(`"${label}"`));
			// The field is not there on the first look, as on iOS 26.5 under load.
			if (predicate.includes('XCUIElementTypeTextField')) return looks++ ? [{ ELEMENT: 'field' }] : [];
			return found ? [{ ELEMENT: found }] : [];
		},
		isElementDisplayed: async () => true,
		getElementRect: async () => ({ x: 10, y: 100, width: 100, height: 40 }),
		getElementAttribute: async () => 'MyBicocca',
		elementClear: async () => {},
		elementSendKeys: async (id: string, text: string) => void done.push(`${id}: ${text}`),
		elementClick: async (id: string) => void done.push(id)
	} as unknown as WebdriverIO.Browser;
	await addToHomeScreen({ browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 440, height: 956 }) }, 'MyBicocca');
	assert.deepEqual(done.filter((d) => !d.startsWith('mobile: ')), ['Share', 'Add to Home Screen', 'field: MyBicocca', 'Add', 'com.apple.springboard 10 s', 'MyBicocca', `auto ${IDLE_WAIT} s`]);
});

test("Safari's own address is not taken for the name, and a form that takes 15 s to come is waited for", { timeout: 60_000 }, async () => {
	const typed: string[] = [];
	let pressed = Infinity;
	const browser = {
		execute: async () => {},
		updateSettings: async () => {},
		findElements: async (_using: string, predicate: string) => {
			if (predicate.includes('XCUIElementTypeTextField')) {
				const fields = [...(predicate.includes('name != "TabBarItemTitle"') ? [] : ['address']), ...(Date.now() - pressed > 15_000 ? ['name'] : [])];
				return fields.map((ELEMENT) => ({ ELEMENT }));
			}
			const found = ['Share', 'Add to Home Screen', 'Add', 'MyBicocca'].find((label) => predicate.includes(`"${label}"`));
			return found ? [{ ELEMENT: found }] : [];
		},
		isElementDisplayed: async () => true,
		getElementRect: async () => ({ x: 10, y: 100, width: 100, height: 40 }),
		getElementAttribute: async () => 'MyBicocca',
		elementClear: async () => {},
		elementSendKeys: async (id: string, text: string) => void typed.push(`${id}: ${text}`),
		elementClick: async (id: string) => {
			if (id === 'Add to Home Screen') pressed = Date.now();
		}
	} as unknown as WebdriverIO.Browser;
	await addToHomeScreen({ browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 440, height: 956 }) }, 'MyBicocca');
	assert.deepEqual(typed, ['name: MyBicocca']);
});

for (const late of [0, 2000])
	test(`on an iPad the share sheet's folded list is opened, and swiped where the sheet hangs, ${late} ms after its button`, async () => {
		const done: string[] = [];
		let shared = Infinity;
		let open = false;
		let swipes = 0;
		const there = () => Date.now() - shared >= late;
		const browser = {
			execute: async (command: string, args: { fromX: number }) => {
				if (command !== 'mobile: dragFromToWithVelocity' || (open && swipes)) return;
				assert.ok(there(), 'a swipe before the sheet is there meets the page and closes it');
				// The sheet is 375 points wide at 426: a finger beside it closes it.
				assert.ok(args.fromX > 426 && args.fromX < 801, `a swipe at ${args.fromX} is beside the sheet`);
				swipes++;
			},
			updateSettings: async () => {},
			findElements: async (_using: string, predicate: string) => {
				if (predicate.includes('XCUIElementTypePopover')) return there() ? [{ ELEMENT: 'sheet' }] : [];
				if (predicate.includes('XCUIElementTypeTextField')) return [{ ELEMENT: 'field' }];
				if (predicate.includes('"Add to Home Screen"') && open && swipes) return [{ ELEMENT: 'Add to Home Screen' }];
				if (predicate.includes('"View More"')) return there() && !open ? [{ ELEMENT: 'View More' }] : [];
				if (predicate.includes('"Add to Home Screen"')) return [];
				const found = ['Share', 'Add', 'MyBicocca'].find((label) => predicate.includes(`"${label}"`));
				return found ? [{ ELEMENT: found }] : [];
			},
			isElementDisplayed: async () => true,
			getElementRect: async (id: string) => (id === 'sheet' ? { x: 426, y: 100, width: 375, height: 1050 } : { x: 442, y: 805, width: 343, height: 64 }),
			getElementAttribute: async () => 'MyBicocca',
			elementClear: async () => {},
			elementSendKeys: async () => {},
			elementClick: async (id: string) => {
				done.push(id);
				if (id === 'Share') shared = Date.now();
				if (id === 'View More') open = true;
			}
		} as unknown as WebdriverIO.Browser;
		await addToHomeScreen({ browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 820, height: 1180 }) }, 'MyBicocca');
		assert.deepEqual(done, ['Share', 'View More', 'Add to Home Screen', 'Add', 'MyBicocca']);
		assert.equal(swipes, 1);
	});

/** A share sheet at 786, 90 whose elements are placed from its own corner, as iPadOS 26.0 gives them, or at `more`. */
function sheetApp({ actionsMore, clickWorks = true, more = { x: 274, y: 232 } }: { actionsMore: boolean; clickWorks?: boolean; more?: { x: number; y: number } }) {
	const done: string[] = [];
	let swipes = 0;
	const opened = () => done.includes(clickWorks ? 'actions More' : 'tap 1102, 389') || (!actionsMore && swipes > 0);
	const browser = {
		execute: async (command: string, at: { x: number; y: number }) => {
			if (command === 'mobile: tap') done.push(`tap ${at.x}, ${at.y}`);
			if (command !== 'mobile: dragFromToWithVelocity') return;
			assert.ok(!actionsMore || opened(), 'a swipe closes the short sheet');
			swipes++;
		},
		updateSettings: async () => {},
		findElements: async (_using: string, predicate: string) => {
			const open = done.includes('Share');
			if (predicate.includes('"actionGroupCell"')) return open && actionsMore && !opened() ? [{ ELEMENT: 'actions More' }] : [];
			assert.ok(!/"More"/.test(predicate) || predicate.includes('Tab Options'), "the apps' More is not asked for");
			if (predicate.includes('XCUIElementTypePopover')) return open ? [{ ELEMENT: 'sheet' }] : [];
			if (predicate.includes('XCUIElementTypeTextField')) return [{ ELEMENT: 'field' }];
			if (predicate.includes('"Add to Home Screen"')) return opened() ? [{ ELEMENT: 'Add to Home Screen' }] : [];
			const found = ['Share', 'Add', 'MyBicocca'].find((label) => predicate.includes(`"${label}"`));
			return found ? [{ ELEMENT: found }] : [];
		},
		isElementDisplayed: async () => true,
		getElementRect: async (id: string) => (id === 'sheet' ? { x: 786, y: 90, width: 375, height: 379 } : { ...more, width: 83, height: 134 }),
		getElementAttribute: async (_id: string, name: string) => (name === 'hittable' ? 'false' : 'MyBicocca'),
		elementClear: async () => {},
		elementSendKeys: async () => {},
		elementClick: async (id: string) => void done.push(id)
	} as unknown as WebdriverIO.Browser;
	return { done, add: () => addToHomeScreen({ browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 1180, height: 820 }) }, 'MyBicocca') };
}

test('the short sheet of iPadOS 26.0 is opened by the "More" of its actions, and not swiped before', { timeout: 60_000 }, async () => {
	const { done, add } = sheetApp({ actionsMore: true });
	await add();
	assert.deepEqual(done, ['Share', 'actions More', 'Add to Home Screen', 'Add', 'MyBicocca']);
});

test('where the press on that "More" opens nothing it is touched where the sheet shows it', { timeout: 60_000 }, async (t) => {
	t.mock.method(console, 'log', () => {});
	const { done, add } = sheetApp({ actionsMore: true, clickWorks: false });
	await add();
	assert.deepEqual(done, ['Share', 'actions More', 'tap 1102, 389', 'Add to Home Screen', 'Add', 'MyBicocca']);
});

for (const [where, more] of [
	['given from the screen', { x: 1060, y: 322 }],
	['whose place would be under the sheet', { x: 274, y: 330 }]
] as const)
	test(`a "More" ${where} is not touched a second time`, { timeout: 60_000 }, async () => {
		const { done, add } = sheetApp({ actionsMore: true, clickWorks: false, more });
		await assert.rejects(add(), /a swipe closes the short sheet/);
		assert.deepEqual(done, ['Share', 'actions More']);
	});

test('a full share sheet, whose "More" is the apps\u2019 alone, is swiped', { timeout: 60_000 }, async () => {
	const { done, add } = sheetApp({ actionsMore: false });
	await add();
	assert.deepEqual(done, ['Share', 'Add to Home Screen', 'Add', 'MyBicocca']);
});

test('a Share button that opened no sheet, and is still within a finger\u2019s reach, is pressed once more, before anything is swiped', { timeout: 60_000 }, async () => {
	const done: string[] = [];
	const shares = () => done.filter((d) => d === 'Share').length;
	const browser = {
		execute: async (command: string) => assert.ok(!command.startsWith('mobile: drag') || shares() > 1, 'the page was swiped'),
		updateSettings: async () => {},
		findElements: async (_using: string, predicate: string) => {
			const there = shares() > 1;
			if (predicate.includes('XCUIElementTypePopover')) return there ? [{ ELEMENT: 'sheet' }] : [];
			if (predicate.includes('XCUIElementTypeTextField')) return [{ ELEMENT: 'field' }];
			const found = ['Share', 'Add to Home Screen', 'Add', 'MyBicocca'].find((label) => predicate.includes(`"${label}"`));
			return found && (there || found !== 'Add to Home Screen') ? [{ ELEMENT: found }] : [];
		},
		isElementDisplayed: async () => true,
		getElementRect: async () => ({ x: 426, y: 100, width: 375, height: 1050 }),
		getElementAttribute: async (_id: string, name: string) => (name === 'hittable' ? 'true' : 'MyBicocca'),
		elementClear: async () => {},
		elementSendKeys: async () => {},
		elementClick: async (id: string) => void done.push(id)
	} as unknown as WebdriverIO.Browser;
	await addToHomeScreen({ browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 1180, height: 820 }) }, 'MyBicocca');
	assert.deepEqual(done, ['Share', 'Share', 'Add to Home Screen', 'Add', 'MyBicocca']);
});
