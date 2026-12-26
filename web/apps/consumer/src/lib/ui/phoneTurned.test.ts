import { describe, expect, it } from 'vitest';
import {
	isPhone,
	isPhoneTurned,
	screenFacts,
	videoFillsScreen,
	type ScreenFacts
} from './phoneTurned.ts';

type Facts = Omit<ScreenFacts, 'handheld'>;
const ON_ITS_SIDE = { type: 'landscape-primary', angle: 90 };
const OTHER_SIDE = { type: 'landscape-secondary', angle: 270 };
const UPRIGHT = { type: 'portrait-primary', angle: 0 };

/** What it is, the facts, whether it is a phone, whether the message shows. */
const handhelds: [string, Facts, boolean, boolean][] = [
	/* As measured on Android 16, 17 and 12. "Desktop site" and the keyboard change none of these. */
	['phone, Chrome 159', { width: 393, height: 851, ...UPRIGHT }, true, false],
	['phone, Chrome 159, turned', { width: 851, height: 393, ...ON_ITS_SIDE }, true, true],
	['phone, Firefox', { gecko: true, width: 306, height: 663, ...UPRIGHT }, true, false],
	['phone, Firefox, turned', { gecko: true, width: 663, height: 306, ...ON_ITS_SIDE }, true, true],
	['phone, Firefox 115', { gecko: true, width: 312, height: 555, ...UPRIGHT }, true, false],
	[
		'phone, Firefox 115, turned',
		{ gecko: true, width: 555, height: 312, ...ON_ITS_SIDE },
		true,
		true
	],
	['closed foldable', { width: 412, height: 797, ...UPRIGHT }, true, false],
	['closed foldable, turned', { width: 797, height: 412, ...ON_ITS_SIDE }, true, true],
	/* Unfolded and closed again on its side: Chrome keeps the type it had open, for the angle is the same. */
	[
		'closed foldable, closed while turned',
		{ width: 797, height: 412, type: 'portrait-secondary', angle: 90 },
		true,
		true
	],
	[
		'phone, Firefox 136, turned, the size still upright',
		{ gecko: true, width: 360, height: 640, ...ON_ITS_SIDE },
		true,
		true
	],
	['open foldable', { width: 842, height: 701, type: 'landscape-primary', angle: 0 }, false, false],
	[
		'open foldable, upright',
		{ width: 701, height: 842, type: 'portrait-secondary', angle: 90 },
		false,
		false
	],
	['tablet of exactly 600', { width: 600, height: 960, ...UPRIGHT }, false, false],
	['tablet of exactly 600, turned', { width: 960, height: 600, ...ON_ITS_SIDE }, false, false],
	['tablet', { width: 800, height: 1280, ...UPRIGHT }, false, false],
	['tablet, turned', { width: 1280, height: 800, ...ON_ITS_SIDE }, false, false],

	/* The two tablets as Firefox would count them with larger text: 115 % and 150 %. Reckoned. */
	[
		'tablet, Firefox, text 115 %',
		{ gecko: true, width: 835, height: 522, ...ON_ITS_SIDE },
		false,
		false
	],
	[
		'tablet, Firefox, text 150 %',
		{ gecko: true, width: 853, height: 533, ...ON_ITS_SIDE },
		false,
		false
	],
	[
		'tablet of 5:3, Firefox, large text',
		{ gecko: true, width: 900, height: 537, ...ON_ITS_SIDE },
		false,
		false
	],
	['a phone of that shape, Chrome', { width: 853, height: 533, ...ON_ITS_SIDE }, true, true],

	/* Firefox 152 on a tablet and on foldables, which it calls "X11; Linux x86_64" there. */
	['tablet, Firefox 152', { gecko: true, width: 960, height: 600, ...ON_ITS_SIDE }, false, false],
	[
		'tablet, Firefox 152, text 130 %',
		{ gecko: true, width: 736, height: 460, ...ON_ITS_SIDE },
		false,
		false
	],
	[
		'closed foldable, Firefox 152',
		{ gecko: true, width: 628, height: 324, ...ON_ITS_SIDE },
		true,
		true
	],
	[
		'open foldable, Firefox 152',
		{ gecko: true, width: 442, height: 368, type: 'landscape-primary', angle: 0 },
		false,
		false
	],
	[
		'open foldable, Firefox 152, upright',
		{ gecko: true, width: 368, height: 442, type: 'portrait-primary', angle: 90 },
		false,
		false
	],

	/* By what the browsers document. */
	['phone, on its other side', { width: 851, height: 393, ...OTHER_SIDE }, true, true],
	['upside down', { width: 393, height: 851, type: 'portrait-secondary', angle: 180 }, true, false],
	['iPhone, iOS 15.5', { width: 390, height: 844, angle: 0 }, true, false],
	['iPhone, iOS 15.5, turned left', { width: 390, height: 844, angle: 90 }, true, true],
	['iPhone, iOS 15.5, turned right', { width: 390, height: 844, angle: -90 }, true, true],
	['iPhone, iOS 26, turned', { width: 402, height: 874, ...ON_ITS_SIDE }, true, true],
	/* An iPad has the older angle as well: there only the size decides. The mini is the smallest. */
	['iPad mini', { width: 744, height: 1133, ...UPRIGHT }, false, false],
	['iPad mini, turned', { width: 744, height: 1133, ...ON_ITS_SIDE }, false, false],
	['iPad mini, iOS 15.5, turned', { width: 744, height: 1133, angle: 90 }, false, false],
	['short side of 599', { width: 960, height: 599, ...ON_ITS_SIDE }, true, true],
	[
		'small screen that stands wide by itself',
		{ width: 911, height: 512, type: 'landscape-primary', angle: 0 },
		false,
		false
	],
	[
		'the same, stood upright',
		{ width: 512, height: 911, type: 'portrait-primary', angle: 90 },
		false,
		false
	],
	['no angle told', { width: 851, height: 393, type: 'landscape-primary' }, true, false],
	['no size told', { ...ON_ITS_SIDE }, false, false],
	['a size of nothing', { width: 0, height: 0, ...ON_ITS_SIDE }, false, false]
];

/* As wide as high: the window says nothing either way. */
const WINDOW = { windowWidth: 300, windowHeight: 300 };

describe('a phone on its side', () => {
	it.each(handhelds)('%s', (_, facts, phone, turned) => {
		expect(isPhone({ handheld: true, ...WINDOW, ...facts })).toBe(phone);
		expect(isPhoneTurned({ handheld: true, ...WINDOW, ...facts })).toBe(turned);
	});

	it('covers no window higher than wide, whatever the screen still says', () => {
		const late = { handheld: true, gecko: true, width: 663, height: 306, ...ON_ITS_SIDE };
		expect(isPhoneTurned({ ...late, windowWidth: 306, windowHeight: 534 })).toBe(false);
		expect(isPhoneTurned({ ...late, windowWidth: 602, windowHeight: 226 })).toBe(true);
	});

	it('takes a window wider than high for nothing: the keyboard, a split screen', () => {
		const upright = { handheld: true, width: 393, height: 851, ...UPRIGHT };
		expect(isPhoneTurned({ ...upright, windowWidth: 393, windowHeight: 300 })).toBe(false);
	});

	it.each(handhelds)('never on a computer: %s', (_, facts) => {
		expect(isPhone({ handheld: false, ...facts })).toBe(false);
		expect(isPhoneTurned({ handheld: false, ...facts })).toBe(false);
	});
});

describe('what the browser says', () => {
	const win = (screen: object, orientation?: number) =>
		({ screen, orientation, innerWidth: 844, innerHeight: 390 }) as unknown as Window;

	it('reads the older angle where there is no screen.orientation (iOS 15.5)', () => {
		expect(screenFacts(win({ width: 390, height: 844 }, -90))).toEqual({
			wide: false,
			width: 390,
			height: 844,
			handheld: true,
			gecko: false,
			windowWidth: 844,
			windowHeight: 390,
			type: undefined,
			angle: -90
		});
	});

	it('knows Firefox by its engine, whatever name it goes by', () => {
		const screen = { width: 663, height: 306, orientation: ON_ITS_SIDE };
		const firefox = { ...win(screen, 90), mozInnerScreenX: 0 } as Window;
		expect(screenFacts(firefox).gecko).toBe(true);
	});

	it("goes by the older angle where the screen's is an old one: Firefox 115, its keyboard up", () => {
		const stale = { type: 'landscape-primary', angle: 0 };
		const turned = win({ width: 555, height: 312, orientation: stale }, 90);
		const facts = screenFacts({
			...turned,
			innerWidth: 450,
			innerHeight: 58,
			mozInnerScreenX: 0
		} as Window);
		expect(facts.angle).toBe(90);
		expect(isPhoneTurned(facts)).toBe(true);
	});

	it('goes by the whole screen, not by the window: an iPad in a narrow Split View', () => {
		const screen = { width: 744, height: 1133, orientation: ON_ITS_SIDE };
		const facts = screenFacts({ ...win(screen, 90), innerWidth: 320, innerHeight: 744 } as Window);
		expect(facts).toMatchObject({ width: 744, height: 1133, handheld: true });
		expect(isPhone(facts)).toBe(false);
		expect(isPhoneTurned(facts)).toBe(false);
	});

	it('knows a computer by the older angle missing', () => {
		const screen = {
			width: 911,
			height: 512,
			orientation: { type: 'landscape-primary', angle: 0 }
		};
		expect(screenFacts(win(screen)).handheld).toBe(false);
	});
});

describe('a video that fills the screen', () => {
	const page = (videos: object[], fullscreen: object = {}) =>
		({ querySelectorAll: () => videos, ...fullscreen }) as unknown as Document;

	it('is none where no video fills the screen, with or without fullscreenElement', () => {
		expect(videoFillsScreen(page([{}]))).toBe(false);
		expect(videoFillsScreen(page([{ webkitDisplayingFullscreen: false }]))).toBe(false);
	});

	it("is one in the system's player, or in full screen", () => {
		expect(videoFillsScreen(page([{}, { webkitDisplayingFullscreen: true }]))).toBe(true);
		expect(videoFillsScreen(page([], { fullscreenElement: null }))).toBe(false);
		expect(videoFillsScreen(page([], { fullscreenElement: {} }))).toBe(true);
	});
});
