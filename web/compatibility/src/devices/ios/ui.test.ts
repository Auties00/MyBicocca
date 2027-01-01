// The iOS helpers that read the accessibility tree, against a stand-in session: an element found and
// gone before it is read is not shown (CI run 51478606835, iPadOS 15.5: the outside region of a menu
// that closed by itself, "PopoverDismissRegion", stale as Safari started, failed the whole target).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IDLE_WAIT } from './capabilities.ts';
import { appWindow, atDots, dotsDrawn, closePageMenu, displayed, gone, leaveVideo, moveWindow, named, resizeWindow, settings, SITE_ITEM, ZOOM_LARGER, ZOOM_SMALLER, type Native } from './ui.ts';

function session(displayedOf: (id: string) => Promise<boolean>): Native {
	const browser = {
		findElements: async () => [{ 'element-6066-11e4-a52f-4d0cdf86b8b9': 'region' }, { 'element-6066-11e4-a52f-4d0cdf86b8b9': 'alert' }],
		isElementDisplayed: displayedOf
	} as unknown as WebdriverIO.Browser;
	return { browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 1024, height: 1366 }) };
}

test('an element gone between being found and being read is not shown', async () => {
	const stale = Object.assign(new Error('The previously found element ""PopoverDismissRegion" Other" is not present in the current view anymore'), { name: 'stale element reference' });
	const ui = session(async (id) => {
		if (id === 'region') throw stale;
		return true;
	});
	assert.deepEqual(await displayed(ui, 'name == "PopoverDismissRegion"'), ['alert']);
});

test('any other error of the session is not taken for an element gone', async () => {
	const ui = session(async () => {
		throw new Error('A session is either terminated or not started');
	});
	await assert.rejects(displayed(ui, 'type == "XCUIElementTypeAlert"'), /terminated or not started/);
	assert.equal(gone(new Error('stale element reference')), false);
	assert.throws(() => gone(new Error('invalid session id')), /invalid session id/);
});

/**
 * A stand-in Settings: a first list that may hold the page, a search that finds it only when told to
 * (iPadOS 26.5 on the rented Mac, 24 Dec 2026: "No Results for “Multitasking & Gestures”", the page a
 * row of the sidebar), and the page's options as 26.5 labels them, the chosen one with the value 1.
 * `missed`: how many presses on an option it does not take.
 */
function settingsApp(list: string[], found?: string, moving = 0, missed = 0) {
	const settingsAsked: { defaultActiveApplication: string; waitForIdleTimeout: number }[] = [];
	const looks: string[] = [];
	const pressed: string[] = [];
	const typed: string[] = [];
	const shown = new Set(list);
	let chosen = '';
	const page = ['Full-Screen Apps, Always use apps full screen and swipe Home to switch between them.', 'Windowed Apps, Resize and arrange multiple windows in a single space to multitask with ease.'];
	const matches = (id: string, predicate: string) =>
		id === 'search'
			? predicate.includes('XCUIElementTypeSearchField')
			: predicate.includes(`label == "${id}"`) || (id.includes(',') && predicate.includes(`label BEGINSWITH "${id.slice(0, id.indexOf(','))},"`));
	const browser = {
		execute: async () => true,
		updateSettings: async (settings: { defaultActiveApplication: string; waitForIdleTimeout: number }) => {
			settingsAsked.push(settings);
		},
		getElementRect: async (id: string) => {
			looks.push(id);
			return { x: 0, y: moving-- > 0 ? 900 - 40 * looks.length : 300, width: 300, height: 44 };
		},
		findElements: async (_using: string, predicate: string) =>
			[...shown, 'search'].filter((id) => matches(id, predicate)).map((id) => ({ 'element-6066-11e4-a52f-4d0cdf86b8b9': id })),
		isElementDisplayed: async () => true,
		elementClick: async (id: string) => {
			pressed.push(id);
			if (id === list[0]) assert.ok(moving <= 0, 'pressed while the list still ran on');
			if (id === 'Multitasking & Gestures') for (const r of page) shown.add(r);
			if (page.includes(id) && missed-- <= 0) chosen = id;
		},
		elementClear: async () => {},
		elementSendKeys: async (_id: string, text: string) => {
			typed.push(text);
			if (found) shown.add(found);
		},
		getElementAttribute: async (id: string) => (page.includes(id) ? (id === chosen ? '1' : null) : typed.at(-1))
	} as unknown as WebdriverIO.Browser;
	const ui: Native = { browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 820, height: 1180 }) };
	return { ui, pressed, typed, settingsAsked };
}

test("a turned iPad's sidebar is scrolled in itself, not in the page beside it", { timeout: 60_000 }, async () => {
	const app = settingsApp(['General']);
	const list: number[] = [];
	app.ui.window = async () => ({ width: 1180, height: 820 });
	const { findElements } = app.ui.browser;
	(app.ui.browser as { execute: unknown }).execute = async (name: string, args: { fromX: number }) => {
		if (name === 'mobile: dragFromToWithVelocity') list.push(args.fromX);
	};
	// The row stands below the sidebar's fold until a finger moves the sidebar, 320 points wide.
	(app.ui.browser as { findElements: unknown }).findElements = async (using: string, predicate: string) =>
		predicate.startsWith('label == "Multitasking & Gestures"')
			? list.some((x) => x < 320)
				? [{ 'element-6066-11e4-a52f-4d0cdf86b8b9': 'Multitasking & Gestures' }]
				: []
			: (findElements as (using: string, predicate: string) => Promise<unknown>)(using, predicate);
	await settings(app.ui, 'Multitasking & Gestures', ['Windowed Apps'], true);
	assert.deepEqual(app.typed, [], 'found in the list, not searched for');
	assert.equal(app.pressed[0], 'Multitasking & Gestures');
});

test('the list of Settings in a small window is scrolled inside it, and by less than it shows', { timeout: 60_000 }, async () => {
	const app = settingsApp(['General']);
	const flicks: { fromX: number; fromY: number; toY: number }[] = [];
	const { findElements, getElementRect } = app.ui.browser;
	const id = (name: string) => [{ 'element-6066-11e4-a52f-4d0cdf86b8b9': name }];
	Object.assign(app.ui.browser, {
		execute: async (name: string, args: { fromX: number; fromY: number; toY: number }) => void (name === 'mobile: dragFromToWithVelocity' && flicks.push(args)),
		getElementRect: async (of: string) => (of === 'window' ? { x: 20, y: 285, width: 780, height: 610 } : (getElementRect as unknown as (of: string) => Promise<unknown>)(of)),
		findElements: async (using: string, predicate: string) =>
			predicate.includes('XCUIElementTypeWindow')
				? id('window')
				: predicate.startsWith('label == "Multitasking & Gestures"')
					? (flicks.length > 1 ? id('Multitasking & Gestures') : [])
					: (findElements as unknown as (using: string, predicate: string) => Promise<unknown>)(using, predicate)
	});
	await settings(app.ui, 'Multitasking & Gestures', ['Windowed Apps'], true);
	assert.deepEqual(app.typed, []);
	assert.equal(flicks.length, 2);
	for (const { fromX, fromY, toY } of flicks) {
		assert.ok(fromX > 20 && fromX < 340 && fromY < 895 && toY > 285, JSON.stringify(flicks));
		assert.ok(fromY - toY < 610 / 2);
	}
});

test('a press on the page\u2019s row that Settings did not take is made once more, and no more', { timeout: 60_000 }, async (t) => {
	const log = t.mock.method(console, 'log', () => {});
	for (const [untaken, works] of [[1, true], [2, false]] as const) {
		const app = settingsApp(['General', 'Multitasking & Gestures']);
		const { elementClick, findElements } = app.ui.browser as unknown as { elementClick: (id: string) => Promise<void>; findElements: (using: string, predicate: string) => Promise<unknown[]> };
		let rows = 0;
		Object.assign(app.ui.browser, {
			elementClick: async (id: string) => void (id === 'Multitasking & Gestures' && ++rows <= untaken ? app.pressed.push(id) : await elementClick(id)),
			// The search finds nothing more either.
			findElements
		});
		log.mock.resetCalls();
		const asked = settings(app.ui, 'Multitasking & Gestures', ['Windowed Apps'], true);
		if (works) await asked;
		else await assert.rejects(asked, /Windowed Apps is not on the screen/);
		assert.equal(app.pressed.filter((id) => id === 'Multitasking & Gestures').length, 2);
		assert.match(String(log.mock.calls[0]?.arguments[0]), /after the press on Multitasking & Gestures: pressed once more/);
	}
});

test('an option missing where the page\u2019s row is out of sight is an error at once, by its own name', { timeout: 60_000 }, async () => {
	const app = settingsApp(['General', 'Multitasking & Gestures']);
	const { elementClick, findElements } = app.ui.browser as unknown as { elementClick: (id: string) => Promise<void>; findElements: (using: string, predicate: string) => Promise<unknown[]> };
	let gone = false;
	Object.assign(app.ui.browser, {
		elementClick: async (id: string) => void (id === 'Multitasking & Gestures' ? ((gone = true), app.pressed.push(id)) : await elementClick(id)),
		findElements: async (using: string, predicate: string) => (gone ? [] : findElements(using, predicate))
	});
	await assert.rejects(settings(app.ui, 'Multitasking & Gestures', ['Stage Manager'], true), /Settings' Stage Manager is not on the screen/);
	assert.deepEqual(app.pressed, ['Multitasking & Gestures']);
});

test('Settings from its own list: the page as a row there, then the option by its 26.5 name, never the search', { timeout: 60_000 }, async () => {
	const app = settingsApp(['General', 'Multitasking & Gestures']);
	await settings(app.ui, 'Multitasking & Gestures', ['Full-Screen Apps', 'Full Screen Apps'], true);
	assert.deepEqual(app.pressed, ['Multitasking & Gestures', 'Full-Screen Apps, Always use apps full screen and swipe Home to switch between them.']);
	assert.deepEqual(app.typed, [], 'the search field is not used');
});

test('an option Settings does not show as chosen after the press is pressed once more, and no more', { timeout: 60_000 }, async (t) => {
	const log = t.mock.method(console, 'log', () => {});
	const option = 'Full-Screen Apps, Always use apps full screen and swipe Home to switch between them.';
	for (const [missed, said] of [[1, 1], [9, 2]] as const) {
		log.mock.resetCalls();
		const app = settingsApp(['Multitasking & Gestures'], undefined, 0, missed);
		await settings(app.ui, 'Multitasking & Gestures', ['Full-Screen Apps', 'Full Screen Apps'], true);
		assert.deepEqual(app.pressed, ['Multitasking & Gestures', option, option]);
		assert.equal(log.mock.calls.length, said);
		assert.match(String(log.mock.calls[0]!.arguments[0]), /does not show Full-Screen Apps or Full Screen Apps as chosen/);
	}
});

test('Settings by its search when its list does not have the page', { timeout: 60_000 }, async () => {
	const app = settingsApp(['General'], 'Multitasking & Gestures');
	await settings(app.ui, 'Multitasking & Gestures', 'Windowed Apps', true);
	assert.deepEqual(app.pressed, ['search', 'Multitasking & Gestures', 'Windowed Apps, Resize and arrange multiple windows in a single space to multitask with ease.']);
	assert.deepEqual(app.typed, ['Multitasking & Gestures']);
});

test('a row of a list that still runs on is pressed once it stands still', { timeout: 30_000 }, async () => {
	const app = settingsApp(['Multitasking & Gestures'], undefined, 4);
	await settings(app.ui, 'Multitasking & Gestures', 'Windowed Apps', true);
	assert.equal(app.pressed[0], 'Multitasking & Gestures');
});

test("Settings is waited for as long as XCTest does by itself, the browser for a second again after it", { timeout: 30_000 }, async () => {
	const app = settingsApp(['Multitasking & Gestures']);
	await settings(app.ui, 'Multitasking & Gestures', 'Windowed Apps');
	assert.deepEqual(app.settingsAsked, [
		{ defaultActiveApplication: 'com.apple.Preferences', waitForIdleTimeout: 10 },
		{ defaultActiveApplication: 'auto', waitForIdleTimeout: IDLE_WAIT }
	]);
});

test('an option by any of its names, whole or before the comma of a longer label', () => {
	assert.equal(named(['Full-Screen Apps', 'Full Screen Apps']), '(label == "Full-Screen Apps" OR label BEGINSWITH "Full-Screen Apps," OR label == "Full Screen Apps" OR label BEGINSWITH "Full Screen Apps,")');
});

test("iOS 26.5's page menu is known by its own words: its first item and its text size buttons", () => {
	assert.match(SITE_ITEM, /"Hide Distracting Items"/);
	assert.match(ZOOM_SMALLER, /"Decrease text size"/);
	assert.match(ZOOM_LARGER, /"Increase text size"/);
	// The older names stay.
	assert.match(ZOOM_SMALLER, /textformat\.size\.smaller/);
	assert.match(ZOOM_LARGER, /textformat\.size\.larger/);
});

test("iOS 26.5's text size bar, which has no menu button, is closed by a touch on the page beside it", async () => {
	let open = true;
	const taps: { x: number; y: number }[] = [];
	const browser = {
		execute: async (_name: string, at: { x: number; y: number }) => {
			taps.push(at);
			open = false;
		},
		findElements: async (_using: string, predicate: string) => (open && predicate === ZOOM_LARGER ? [{ 'element-6066-11e4-a52f-4d0cdf86b8b9': 'larger' }] : []),
		isElementDisplayed: async () => true,
		getElementRect: async () => ({ x: 240, y: 755, width: 20, height: 24 }),
		elementClick: async (id: string) => assert.fail(`pressed ${id}, which would change the text size`)
	} as unknown as WebdriverIO.Browser;
	await closePageMenu({ browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 390, height: 844 }) });
	assert.deepEqual(taps, [{ x: 240, y: 378 }], 'one touch, in the page above the bar');
});

const UPRIGHT = { width: 820, height: 1180 };

/** SpringBoard's corner of a window at 202,175 (iPadOS 26.5): the grabber, the cards, and what a drag does. */
function springboard(cardsAfter: number, covered = () => false, rects = { grabber: { x: 599, y: 870, width: 40, height: 40 }, card: { x: 202, y: 175, width: 418, height: 715 } }) {
	const drags: unknown[] = [];
	let cards = 1;
	const browser = {
		updateSettings: async () => {},
		findElements: async (_using: string, predicate: string) =>
			predicate.includes('resize-grabber')
				? [{ 'element-6066-11e4-a52f-4d0cdf86b8b9': 'grabber' }]
				: Array.from({ length: cards }, (_, i) => ({ 'element-6066-11e4-a52f-4d0cdf86b8b9': `card${i}` })),
		isElementDisplayed: async () => !covered(),
		getElementRect: async (id: string) => (id === 'grabber' ? rects.grabber : rects.card),
		execute: async (_name: string, args: unknown) => {
			drags.push(args);
			cards = cardsAfter;
		}
	} as unknown as WebdriverIO.Browser;
	const ui: Native = { browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 820, height: 1180 }) };
	return { ui, drags };
}

test("an iPad's window is resized by SpringBoard's corner grabber, from its middle", { timeout: 30_000 }, async () => {
	const sb = springboard(1);
	await resizeWindow(sb.ui, -100, -200, UPRIGHT);
	assert.deepEqual(sb.drags, [{ fromX: 619, fromY: 890, toX: 519, toY: 690, duration: (sb.drags[0] as { duration: number }).duration }]);
});

test("a window's corner under the keyboard is dragged once the keyboard is away, and a corner that stays hidden fails", { timeout: 30_000 }, async () => {
	let keys = true;
	const sb = springboard(1, () => keys);
	await resizeWindow(sb.ui, -100, -200, UPRIGHT, async () => !(keys = false));
	assert.equal(sb.drags.length, 1);
	const hidden = springboard(1, () => true);
	await assert.rejects(resizeWindow(hidden.ui, -100, -200, UPRIGHT, async () => false), /no corner to resize it by/);
	assert.equal(hidden.drags.length, 0);
});

test("on an iPad on its side, SpringBoard's corner and window are turned to where the screen shows them", { timeout: 30_000 }, async () => {
	// As the iPad Pro on 26.5 said it, and drew it with the corner at 1132,886 of 1376x1032.
	const turned = { width: 1376, height: 1032 };
	const sb = springboard(1, () => false, { grabber: { x: 126, y: 1112, width: 41, height: 40 }, card: { x: 146, y: 244, width: 854, height: 888 } });
	const seen = { x: 244, y: 32, width: 888, height: 854 };
	assert.deepEqual(await resizeWindow(sb.ui, -100, -200, turned), seen);
	assert.deepEqual(await moveWindow(sb.ui, 30, 80, turned), seen);
	assert.deepEqual(
		(sb.drags as Record<string, number>[]).map(({ fromX, fromY, toX, toY }) => ({ fromX, fromY, toX, toY })),
		[{ fromX: 1132, fromY: 886, toX: 1032, toY: 686 }, { fromX: 688, fromY: 36, toX: 718, toY: 116 }]
	);
});

test('a drag that makes another window of the browser fails loudly', { timeout: 30_000 }, async () => {
	await assert.rejects(resizeWindow(springboard(2).ui, -100, -100, UPRIGHT), /changed the browser's windows from 1 to 2/);
});

test("the multitasking dots are touched where they are drawn, in Slide Over too", () => {
	const screen = { width: 810, height: 1080 };
	assert.deepEqual(dotsDrawn({ x: 0, y: 0, width: 810, height: 1080 }, screen), { x: 405, y: 12 });
	assert.deepEqual(dotsDrawn({ x: 0, y: 0, width: 480, height: 1080 }, screen), { x: 240, y: 12 });
	assert.deepEqual(dotsDrawn({ x: 490, y: 0, width: 320, height: 1080 }, screen), { x: 650, y: 12 });
	// Slide Over, as iPadOS 15.5 gives it: at 0,0, drawn 20 points from the right edge.
	assert.deepEqual(dotsDrawn({ x: 0, y: 0, width: 320, height: 1040 }, screen), { x: 630, y: 32 });
});

test("the address below the multitasking dots is not taken for them", () => {
	const own = { x: 0, y: 0, width: 820, height: 1180 };
	assert.equal(atDots({ x: 390, y: 2, width: 40, height: 20 }, own), true);
	assert.equal(atDots({ x: 380, y: 34, width: 60, height: 24 }, own), false, "Safari's address on an upright iPad");
	assert.equal(atDots({ x: 0, y: 0, width: 80, height: 20 }, own), false, 'the clock');
	assert.equal(atDots({ x: 635, y: 2, width: 40, height: 20 }, { x: 490, y: 0, width: 330, height: 1180 }), true, 'a window on the right');
});

for (const playing of [false, true])
	test(`iOS's full-screen player is closed by its own button${playing ? ', which a touch on the picture brings back while it plays' : ''}`, { timeout: 30_000 }, async () => {
		let controls = !playing;
		const done: string[] = [];
		const browser = {
			execute: async (_name: string, at: { fromX: number; fromY: number }) => {
				done.push(`touch ${at.fromX},${at.fromY}`);
				controls = true;
			},
			findElements: async () => (controls ? [{ 'element-6066-11e4-a52f-4d0cdf86b8b9': 'close' }] : []),
			isElementDisplayed: async () => true,
			elementClick: async (id: string) => void done.push(id)
		} as unknown as WebdriverIO.Browser;
		await leaveVideo({ browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 390, height: 844 }) });
		assert.deepEqual(done, playing ? ['touch 195,281', 'close'] : ['close']);
	});

test("the browser's window is waited for while the browser comes to the front", { timeout: 40_000 }, async () => {
	let looks = 0;
	const browser = {
		updateSettings: async () => {},
		findElements: async () => (++looks > 2 ? [{ ELEMENT: 'window' }] : []),
		isElementDisplayed: async () => looks > 3,
		getElementRect: async () => ({ x: 0, y: 0, width: 1180, height: 820 })
	} as unknown as WebdriverIO.Browser;
	const ui = { browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 1180, height: 820 }) };
	assert.deepEqual(await appWindow(ui), { x: 0, y: 0, width: 1180, height: 820 });
	assert.equal(looks, 4);
});
