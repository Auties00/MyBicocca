/*
 * MyBicocca stays upright on phones, as the Android app does: on its side a phone is too low for its
 * pages. Tablets and open foldables turn freely.
 */

/** What the browser says of the screen. What it doesn't say is undefined. */
export interface ScreenFacts {
	/** The whole screen in CSS pixels, not the window: a split screen halves only that. */
	width?: number;
	height?: number;
	/**
	 * Whether the system is a phone's or a tablet's: only there `window.orientation` exists. It is old
	 * and marked as deprecated, but the browsers of iOS and Android keep it, with "desktop site" too.
	 * Where it is missing there is no message, and the app works on its side. Not `pointer: coarse`:
	 * Firefox on Android can deny it for a touch screen, and a laptop used as a tablet says it.
	 */
	handheld: boolean;
	/** Whether it is Firefox with an engine of its own, so not on iOS: see `isTablet`. */
	gecko?: boolean;
	/** The window. Only one plainly upright says anything: see `isPhoneTurned`. */
	windowWidth?: number;
	windowHeight?: number;
	/** How wide this window was when it last stood upright: see `screenFacts`. */
	uprightWidth?: number;
	/** Whether the window, as wide as it is, has been higher than a turned phone's: see `liesByWindow`. */
	wasHigh?: boolean;
	/** `screen.orientation.type`: Safari before 16.4 has none. */
	type?: string;
	/** Degrees from how the device stands by itself, by `window.orientation`: see `screenFacts`. */
	angle?: number;
	/** Whether this screen stands wide by itself, by all it has said so far: see `screenFacts`. */
	wide?: boolean;
}

/** Android's own measure (ScreenOrientation.kt): a short side from here on has room for landscape. */
const LANDSCAPE_MIN_SHORT_SIDE = 600;

/** The screen's short side in CSS pixels, 0 where the browser doesn't say. */
export const shortSide = ({ width, height }: ScreenFacts) => Math.min(width || 0, height || 0);

/**
 * Whether the screen stands wide by itself, as an open foldable's can, a car's or a console's: nobody
 * may be able to turn that one. Its type and its size must both say so, for either can be an old one:
 * Chrome keeps the type of the open screen when a turned foldable is closed, Firefox 136 has told the
 * size one turn late, and iOS never turns the size.
 */
function wideByItself({ width = 0, height = 0, type, angle }: ScreenFacts): boolean {
	if (type === undefined || angle === undefined) return false;
	const asByItself = Math.abs(angle) % 180 === 0;
	return type.startsWith('landscape') === asByItself && width > height === asByItself;
}

/**
 * Whether a screen under 600 may be a tablet's all the same. Firefox on Android enlarges its CSS pixels
 * with the system's text, so a screen counts fewer of them: 960 by 600 at 115 % is 835 by 522. Its page
 * can't learn the text's size, and its name says "Mobile" on tablets too (Firefox 115 and today's), but
 * the shape stays: phones are 16:9 or longer, tablets shorter.
 */
const LONG_AS_A_PHONE = 1.7;
const isTablet = ({ width = 0, height = 0, gecko }: ScreenFacts) =>
	gecko === true && Math.max(width, height) < LONG_AS_A_PHONE * Math.min(width, height);

/** Whether the screen has a phone's size and shape, however it stands. */
function hasPhoneSize(facts: ScreenFacts): boolean {
	const side = shortSide(facts);
	return facts.handheld && side > 0 && side < LANDSCAPE_MIN_SHORT_SIDE && !isTablet(facts);
}

/** A phone, a flip phone, a closed foldable: a small screen for the finger. */
export const isPhone = (facts: ScreenFacts) =>
	hasPhoneSize(facts) && !(facts.wide ?? wideByItself(facts));

/** Whether the screen is turned by a quarter from how it stands by itself. */
export const isSideways = ({ angle }: ScreenFacts) =>
	angle !== undefined && Math.abs(angle) % 180 === 90;

/** The narrowest the pages are laid out: a narrower screen shows one of 320 made smaller (app.html). */
export const NARROWEST = 320;

/**
 * How much wider than upright a window may be and still be none of a turned phone. The page is made
 * smaller by the screen's rounded width, so a screen of 277.33 shows 321 instead of 320; and app.html
 * lays a page of 320 out up to 327 wide for a moment once a field is left, to undo Firefox's zoom.
 */
export const NOT_TURNED_PX = 8;

/** Whether a window is no wider than the phone's screen upright, or no higher than it is on its side. */
const fitsUpright = (facts: ScreenFacts, width: number) =>
	width <= Math.max(shortSide(facts), NARROWEST) + NOT_TURNED_PX;

/**
 * Whether Firefox may still tell how the phone stood before. Firefox 136 kept its 90 degrees after the
 * phone had been turned back, and as the keyboard went, its window was wider than high for a moment
 * (320 by 287): the message came over an upright phone. A phone on its side has a wider window than
 * upright. Compared with this very window as it was, for the screen counts other pixels than a page
 * made smaller or zoomed; and not for the desktop site, whose window is as wide both ways.
 */
function mayBeOldAngle(facts: ScreenFacts): boolean {
	const { gecko, windowWidth = 0, uprightWidth = 0 } = facts;
	return (
		gecko === true &&
		fitsUpright(facts, uprightWidth) &&
		windowWidth <= uprightWidth + NOT_TURNED_PX
	);
}

/**
 * Whether a phone lies on its side. Asked of the screen, never of the window's shape: the keyboard and
 * a split screen make an upright phone's window wider than it is high. By the angle, for iOS keeps the
 * screen's upright size and names no type before 16.4. What the browser doesn't say counts as upright:
 * a message shown wrongly would shut the person out.
 */
export function isPhoneTurned(facts: ScreenFacts): boolean {
	if (!isPhone(facts)) return false;
	/* A window higher than wide is never covered: the screen's word may come before the window turns, by
	   half a second in Firefox, and Firefox 136 has told the screen's size one turn late. */
	const { windowWidth = 0, windowHeight = 0 } = facts;
	return windowHeight <= windowWidth && isSideways(facts) && !mayBeOldAngle(facts);
}

/** How much wider than upright a turned phone's window is, at the least: 1.41 was the least measured. */
const WIDE_AS_TURNED = 1.4;

/**
 * Whether the window can only be a turned phone's, though Firefox tells the screen's size as upright.
 * Firefox 122 and 136 did for as long as anyone looked, with no event to correct it: the type upright
 * too, the angle 0 or already 90. At 90 that reads as a screen that stands wide by itself, so what the
 * screen says of that is not asked here. No upright phone's window is so wide and so low, with the
 * keyboard or in a split screen either. The desktop site is wider than the phone is long, or was higher
 * before the keyboard came; so was an unfolded phone whose closed size is still told.
 *
 * The window alone, so only for a while that no turn takes: see `turnedPhone.svelte.ts`.
 */
export function liesByWindow(facts: ScreenFacts): boolean {
	const { gecko, width = 0, height = 0, windowWidth = 0, windowHeight = 0, wasHigh } = facts;
	if (gecko !== true || wasHigh !== false || !hasPhoneSize(facts)) return false;
	const across = Math.max(width, NARROWEST);
	const along = (height * across) / width;
	return (
		windowWidth >= WIDE_AS_TURNED * across &&
		windowWidth <= along + NOT_TURNED_PX &&
		fitsUpright(facts, windowHeight)
	);
}

/**
 * Whether a video fills the screen, which may turn. iOS plays that one itself, outside the page, and
 * says so only on the video: iOS 15.5 has no `fullscreenElement` at all.
 */
export const videoFillsScreen = (page: Document = document) =>
	Boolean(page.fullscreenElement) ||
	[...page.querySelectorAll('video')].some(
		(video) =>
			(video as HTMLVideoElement & { webkitDisplayingFullscreen?: boolean })
				.webkitDisplayingFullscreen === true
	);

let seen:
	| { sides: string; wide: boolean; uprightWidth?: number; windowWidth: number; wasHigh: boolean }
	| undefined;

/**
 * The facts as they are now. The angle is the older one, for Firefox 115 can keep type and size as they
 * were upright on its side with the keyboard up. A phone would then look like a screen that is wide by
 * itself. So a screen that once did not look like one is none, until its sides measure otherwise, as
 * when the device is folded; the other answer gives way, for the page may have been opened like that.
 * The window's width counts as upright while it is higher than wide, or while the angle says so; not
 * where it is too wide for that, for the window may turn before the angle does.
 */
export function screenFacts(win: Window = window): ScreenFacts {
	const orientation = win.screen.orientation as ScreenOrientation | undefined;
	const older = (win as { orientation?: number }).orientation;
	const facts: ScreenFacts = {
		width: win.screen.width,
		height: win.screen.height,
		handheld: typeof older === 'number',
		gecko: 'mozInnerScreenX' in win,
		windowWidth: win.innerWidth,
		windowHeight: win.innerHeight,
		type: orientation?.type,
		angle: older ?? orientation?.angle
	};
	const sides = `${shortSide(facts)} ${Math.max(win.screen.width, win.screen.height)}`;
	const wide = wideByItself(facts) && (seen?.sides !== sides || seen.wide);
	const upright =
		(win.innerHeight > win.innerWidth || !isSideways(facts)) && fitsUpright(facts, win.innerWidth);
	const before = seen?.sides === sides ? seen : undefined;
	const uprightWidth = upright ? win.innerWidth : before?.uprightWidth;
	const wasHigh =
		!fitsUpright(facts, win.innerHeight) ||
		(before?.windowWidth === win.innerWidth && before.wasHigh);
	seen = { sides, wide, uprightWidth, windowWidth: win.innerWidth, wasHigh };
	return { ...facts, wide, uprightWidth, wasHigh };
}
