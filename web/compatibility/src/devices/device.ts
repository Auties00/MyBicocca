// One interface for every browser the suite drives: desktop browsers through WebDriver (BiDi where
// offered), Android browsers through Appium (chromedriver or geckodriver; the in-page probe where a
// browser has no driver yet), Safari and in-app views on iOS through XCUITest and Appium's web
// context. The suite is written once against it.
//
// Rules for every implementation:
// - Native first: presses, typing and swipes go through the device's own input where it has one
//   (XCUITest, UiAutomator2, WebDriver actions), never by dispatching events in the page.
// - A press on a phone is proven: the marker pixels the page paints are found in a screenshot (looked
//   for first inside the predicted box) before the tap, and are gone after it (devices/native.ts).
// - After `abandon()`, every method of this object throws: a scenario that timed out keeps running in
//   the background, and must not touch the browser the next scenario uses.
// - Nothing here repeats a check. `restart` brings a dead browser back, rebooting the emulator or
//   simulator when its graphics went with it; the suite then carries on with the next scenario.
// - What a device cannot do is absent (an optional member left undefined), so the suite skips with a
//   reason instead of failing.
// - Popups are prevented while provisioning; `popups.answer` is only the fallback.
import type { z } from 'zod';
import type { Browser as BrowserSchema, DeviceInfo as DeviceInfoSchema } from '../config/schema.ts';
import { find, MachineError, SuiteError } from '../core/errors.ts';
import type { ScenarioEvent } from '../contracts/outcome.ts';
import type { Sought } from '../page/contract.ts';
import type { PageApi } from '../page/index.ts';

export type Browser = z.infer<typeof BrowserSchema>;

/** Who and what the run is about, for the report and the comment (config/schema.ts). */
export type DeviceInfo = z.infer<typeof DeviceInfoSchema>;

/** Thrown when the browser or its driver stopped answering. */
export class DeviceDied extends MachineError {
	override readonly code = 'device-died';
}

/**
 * Thrown when a device cannot do what was asked (a setting, a window mode, a bar position) on this
 * browser, system or device. The suite turns it into a skip with the message as the reason; any other
 * error is a failure.
 */
export class Unsupported extends SuiteError {
	readonly code = 'unsupported';
}

/**
 * A control no finger can press now, none being down yet: what the page's `seek` says of it, or that it went
 * after `seek` had marked it (`gone`). A finding about the page, not a fault of the machine.
 */
export class NotPressable extends SuiteError {
	readonly code = 'not-pressable';
	readonly why: Exclude<Sought, 'found'> | 'gone';
	/** What keeps each match of the selector from a press, in the page's words (`unseen`); empty where nothing matches. */
	readonly unseen: string;
	constructor(message: string, why: NotPressable['why'], unseen = '') {
		super(message);
		this.why = why;
		this.unseen = unseen;
	}
}

/** A press that would reach something else than its control: what the page says lies there (`aimed`). */
export class PressCovered extends SuiteError {
	readonly code = 'press-covered';
	readonly by: string;
	constructor(message: string, by: string) {
		super(message);
		this.by = by;
	}
}

/**
 * A failure of the device side itself, declared where it is thrown: the browser's or the system's own
 * menus and settings, provisioning, windowing, native lookups, the driver's session. Only these may
 * end a run's remaining scenarios (suite/context.ts `noteCascade`); a finding about the page never is
 * one, even when the device layer reports it (a control that cannot be scrolled into view, a page that
 * does not answer). When in doubt, a failure is left unmarked: unmarked costs run time, marked wrongly
 * hides findings.
 */
export class DeviceFault extends MachineError {
	override readonly code: string = 'device-fault';
}

/**
 * An iOS simulator that stood still: a touch XCTest gave no answer to in its time, and the simulator's
 * own screenshot (simctl, through neither the browser nor WebDriverAgent) none either. Not a verdict on
 * the page, which may not have been reached: its scenario runs once more after the restart
 * (suite/context.ts `ranAgainFor`). A browser or page that hangs answers that screenshot and is no such fault.
 */
export class SimulatorStill extends DeviceFault {
	override readonly code = 'simulator-still';
	/** Seconds without an answer: the touch's bound and the screenshot's wait. */
	readonly stillFor: number;
	constructor(message: string, stillFor: number) {
		super(message);
		this.stillFor = stillFor;
	}
}

/** Whether the error, or one of its causes, is a DeviceFault. */
export const isDeviceFault = (error: unknown): boolean => find(error, DeviceFault) !== undefined;

/**
 * Thrown by every method of a lease once it has been abandoned (a scenario given up on its time): the
 * calls it left running end, and none reaches the next scenario's browser.
 */
export { Abandoned } from '../core/lease.ts';

/** A control as messages name it: its selector, and the text `seek` looks for in it. */
export function describeControl(what: { css: string; text?: string }): string {
	return what.text ? `${what.css} "${what.text}"` : what.css;
}

/** A point on the screen in pixels of a `screen` screenshot. */
export interface Point {
	x: number;
	y: number;
}

/**
 * The time zone a scenario starts in where the configuration names none: where the students are.
 * Time-zone scenarios set their own.
 */
export const HOME_TIME_ZONE = 'Europe/Rome';

/** What a device can be set to between scenarios. Each implementation applies what it supports. */
export interface Settings {
	colorScheme: 'light' | 'dark';
	reducedMotion: boolean;
	forcedColors: boolean;
	/** IANA time zone (`Europe/Rome`, `America/New_York`, `Asia/Tokyo`). */
	timeZone: string;
	/** Text size: a factor of the default (browser text scaling, Android font scale, iOS content size). */
	textScale: number;
	/** Page zoom in percent (Safari Page Zoom, browser zoom). */
	zoom: number;
	/** Hover and pointer as media queries see them. */
	pointer: 'fine' | 'coarse';
	/** Request the desktop site (iPad, Android). */
	desktopSite: boolean;
	/** Desktop: the browser's default font size in CSS pixels (16 by default). */
	fontSize: number;
	/** Desktop: the browser's minimum font size in CSS pixels (0 by default: none). */
	minimumFontSize: number;
}

export interface CallOptions {
	/** How long the call may take; the default is 30 s. The width sweep needs minutes. */
	timeout?: number;
	/**
	 * Whether to ask the next document when this one unloads during the call. Only for reads with no
	 * side effects (where is the layer, what does the page say); otherwise an unload throws.
	 */
	again?: boolean;
}

/** How a tablet or desktop system shows the browser's window. */
export type WindowMode =
	| 'full'
	| 'split-half'
	| 'split-third'
	| 'slide-over'
	| 'stage-manager'
	| 'freeform'
	| 'desktop-windowing'
	/** iPadOS 26 and later: apps in freely sized windows. */
	| 'ipados-windows';

/** A PDF, and how it was printed where the driver could not print it itself (desktop/windowPrint.ts). */
export type Printed = Buffer & { how?: string };

/** What a browser puts around its page (`Device.surroundings`). */
export interface Surroundings {
	/** What the window or screen holds above and below the page, in points or CSS pixels: title bar, tabs, address bar, toolbars. */
	height: number;
	/** The browser's own controls shown there (its address field, its buttons), by name; absent where the system names none (desktop). */
	controls?: string[];
}

/** Whose script an error without a source came from (`Device.ownErrors`). */
export interface Thrower {
	/** A script of the browser's own. */
	own?: string;
	/** Of an error that is nobody's known: the console's errors about then, for the message. */
	said?: string;
}

export interface Device {
	readonly info: DeviceInfo;

	/** Loads an address in the browser's tab and waits until the document is interactive. */
	open(url: string): Promise<void>;
	/**
	 * The same, in a browser started anew where a keyboard opened in it earlier left a mark that lasts until it
	 * ends (Safari on iOS 26.0, config/ios.ts `keepsKeyboardMark`). Absent where no browser keeps one.
	 */
	openUnmarked?: (url: string) => Promise<void>;
	back(): Promise<void>;
	/**
	 * The system's Back key, pressed once, with no wait for where it goes: for what the page may hold back
	 * (a full-screen video, a page under the message to turn the phone back). Android only.
	 */
	backKey?(): Promise<void>;
	/**
	 * Android: the system's one-time hint over a page shown full screen ("Viewing full screen"),
	 * answered as a person does, by its one button, where it stands within `wait` ms (only named,
	 * not answered, with `answer` false). What it said, or undefined where none came.
	 */
	fullScreenHint?(wait?: number, answer?: boolean): Promise<string | undefined>;
	/**
	 * An iPhone's own full-screen player left as a person does, by its close button: the page's button opens
	 * it, and the page's own controls are not in it. iPhones only.
	 */
	leaveVideo?(): Promise<void>;
	forward(): Promise<void>;
	reload(): Promise<void>;
	/**
	 * Calls a function of the page's bundle (`window.__ci`). Arguments and results are JSON. A
	 * document that unloads during the call throws, unless `again` asks the next one; a browser that
	 * stopped answering throws DeviceDied.
	 */
	call<K extends keyof PageApi>(
		name: K,
		args: Parameters<PageApi[K]>,
		options?: CallOptions
	): Promise<Awaited<ReturnType<PageApi[K]>>>;

	/** Finds the control (`seek`) and proves it is drawn where it can be pressed, without pressing. */
	locate(what: { css: string; text?: string }): Promise<Point>;
	/** Presses the control `seek` finds, natively, and proves the press landed on it. */
	press(what: { css: string; text?: string }): Promise<void>;
	/** Presses the field and types the text with the device's keyboard. */
	fill(what: { css: string }, text: string): Promise<void>;
	/**
	 * The system's side when a scenario failed (Android): what is resumed in front, the windows on the
	 * screen, and the last activity events. Asked only for a failure's evidence (report/evidence.ts).
	 */
	systemState?: () => Promise<{ browser: string; resumed: string | null; windows: string[]; events: string[] }>;
	/** What the browser's start needed besides opening the address (a question answered, the browser brought forward), for the report. */
	startNotes?: () => string[];
	/** Why the browser's last start was not proven on the screen (Windows: another program's window over it); said once, and it fails the scenario it is said to. */
	notShown?: () => string | undefined;
	/** What the last reset found worth saying with the scenario that follows it (Android: the system started again). */
	resetNotes?: () => string[];
	/** What the device did of its own during the scenario, worth saying with it (Android: a first swipe made again); taken once. */
	actionNotes?: () => string[];
	/** Of these, what the report counts, as data; taken once. */
	events?: () => ScenarioEvent[];
	/**
	 * The texts on the screen as its accessibility tree has them (Android; a node's description where it
	 * has no text): each with whether it lies in the page's view, whether its top edge and its bottom
	 * edge each lie strictly inside that view (a text cut at the view's edge ends exactly there), and
	 * its box (screen pixels). For a browser no driver reaches.
	 */
	screenTexts?: () => Promise<
		{ text: string; inPage: boolean; topShown: boolean; bottomShown: boolean; box: { left: number; top: number; right: number; bottom: number } }[]
	>;
	/** One key (`Enter`, `Escape`, `Tab`, `Shift+Tab`, `Backspace`, a character), where there is a keyboard with keys. */
	key?: (key: string) => Promise<void>;
	/** A native drag from one point to another, in screen pixels. */
	swipe(from: Point, to: Point, ms?: number): Promise<void>;
	/**
	 * PNG, upright. `viewport`: the page's viewport only, at its device pixel ratio (pictures, the
	 * restored-after-turning check). `screen`: everything the student sees, bars included.
	 */
	screenshot(of: 'viewport' | 'screen'): Promise<Buffer>;
	/**
	 * A `screen` picture and where the page is in it, found by marks the page draws (page/drawn.ts
	 * `placeMarks`): its visual viewport's top left corner in the picture's pixels, the pixels to a CSS
	 * pixel, and the rows the page shows between the browser's bars. The picture is taken before the
	 * marks are drawn, and none of them is left on the screen after. iOS, where Safari 26 runs the page under its bars.
	 * No `place` where the marks did not show: the picture all the same, to keep. `waited`: the pictures of a screen all
	 * one colour before this one, with nothing drawn over the page yet: it drew itself late.
	 */
	pagePlace?(): Promise<{ png: Buffer; waited?: number; place?: { left: number; top: number; scale: number; shownTop: number; shownBottom: number } }>;

	/** Applies settings; a browser that reads one only at launch is relaunched on the same page. */
	apply?: (settings: Partial<Settings>) => Promise<void>;
	/**
	 * Before each scenario: every Settings value back to the screen configuration's (colour scheme,
	 * motion, forced colours, time zone, text, zoom, pointer, desktop site), orientation and posture as
	 * configured, keyboard hidden, no CPU slowdown, the window's usual size and mode, any installed app
	 * closed, on a blank page.
	 */
	reset(): Promise<void>;
	/**
	 * Returns a copy of this device for one scenario: when the scenario times out, `scenario` calls
	 * its `abandon()`, after which every call made through that copy throws, so code still running
	 * from the abandoned scenario cannot reach the browser the next scenario uses.
	 */
	lease(): Device & { abandon(): void };
	/** Whether the browser still answers. */
	alive(): Promise<boolean>;
	/**
	 * Brings a dead browser back on a blank page, rebooting the emulator or simulator when its
	 * graphics went with it, and then applying again everything provisioning set: the screen
	 * configuration, policies, defaults and bar position.
	 */
	restart(): Promise<void>;
	/** Ends the browser and starts it fresh at an address (an offline start, a cold launch). */
	reopen(url: string): Promise<void>;
	/** Closes the tabs opened since the scenario began, back on the page's own: between the parts of a scenario that runs several flows. Android only. */
	closeOpened?(): Promise<void>;
	/**
	 * Closes the page's tab while the browser goes on running, and opens the address in a new one: no
	 * page cache keeps a page whose tab is closed. Absent on phones whose browser `reopen` ends with its
	 * storage kept.
	 */
	replaceTab?: (url: string) => Promise<void>;
	/** Ends the session and the browser. */
	close(): Promise<void>;

	/** Desktop, and windows of tablets that can be resized: the page's viewport size. */
	window?: {
		/**
		 * Emulated (CDP, BiDi, Firefox's frame script) where the real window cannot get that small. An
		 * iPad's window stops at the system's own limit, and the log says so. Gives the size the page got.
		 */
		resize(width: number, height: number, devicePixelRatio?: number): Promise<{ width: number; height: number }>;
		/** The smallest viewport this browser can give. */
		readonly min: { width: number; height: number };
		/** Whether sizes are emulated rather than real windows. */
		readonly emulated: boolean;
	};
	/** Phones and tablets: turning the device. */
	orientation?: {
		get(): Promise<'portrait' | 'landscape'>;
		set(to: 'portrait' | 'landscape'): Promise<void>;
	};
	/** Foldables: the hinge (`adb emu fold`, the hinge profiles). */
	posture?: {
		set(to: 'closed' | 'half' | 'open'): Promise<void>;
	};
	/** Phones and tablets: the on-screen keyboard. */
	keyboard?: {
		shown(): Promise<boolean>;
		hide(): Promise<void>;
		/**
		 * Tablets: a keyboard minimized to its shortcut bar, with a field focused, brought back by the bar's own
		 * buttons, as a person does. Returns what was pressed, or nothing where there is no such bar.
		 */
		raise?(): Promise<string | undefined>;
		/** Tablets: whether a field has the focus and that shortcut bar takes the foot of the page; `hide` leaves the field. */
		minimized?(): Promise<boolean>;
	};
	/** The browser's own bars over the page. */
	bars?: {
		/**
		 * Screen pixels the browser's and system's bars take at the top and bottom, and what is beside the
		 * page, where the device says so: Android 10 keeps 96 px of an upright Pixel Tablet for a bar.
		 */
		measure(): Promise<{ top: number; bottom: number; left?: number; right?: number }>;
		/**
		 * Swipes the page so that bars that fold, fold. Returns whether they did; with `check` false
		 * the bars are not measured (where it is costly) and it returns true.
		 */
		fold(check?: boolean): Promise<boolean>;
		/** Moves the address or tab bar, where the browser lets it move; relaunches if it must. */
		place?: (where: 'top' | 'bottom' | 'compact') => Promise<void>;
	};
	/**
	 * The browser's or system's own windows over the page. Prevented before the run; `answer`
	 * declines any that still came and returns their names, and `windows` names every browser window
	 * other than the page's, for the check that fails when one is found.
	 */
	popups?: {
		answer(): Promise<string[]>;
		windows(): Promise<string[]>;
		/**
		 * Declines the browser's own question whether the page may use the camera, and nothing else; false
		 * where it does not stand there. Only where that question cannot be kept from coming.
		 */
		refuseCamera?(): Promise<boolean>;
	};
	/** The text of one of the browser's own pages (`chrome://policy`, `chrome://version`). */
	inspect?: (url: string) => Promise<string>;
	/** Tablets and desktops: how the browser's window is shown. */
	windowing?: {
		readonly modes: readonly WindowMode[];
		set(mode: WindowMode): Promise<void>;
	};
	/** Slows the CPU by a factor (CDP on Chromium). */
	cpu?: (slowdown: number) => Promise<void>;
	/** The page as the browser prints it, as PDF; `how` where it was printed otherwise than by the driver. */
	print?: () => Promise<Printed>;
	/** A DevTools command on the page's tab (Chromium on the desktop): what no driver offers, as a script put in the page before its own. */
	devtoolsCommand?: (command: string, params?: object) => Promise<unknown>;
	/**
	 * The tab (or window, or in-app browser context) the last action opened, as a device of its own:
	 * a `window.open` from a press, a link with `target=_blank`. Absent where the device cannot follow
	 * one; the suite then skips, with `Unsupported`, at the step that needs it and no earlier.
	 *
	 * - Found by what is new: the windows (handles, web view contexts) there are now against those
	 *   there were before the action, never by the order a driver lists them in. `expect`, the path
	 *   the step expects the tab at, tells apart several that are new where a device can see their
	 *   addresses. Waits a few seconds for one to appear; none throws an `Error` saying so (`The page
	 *   opened no tab`), which the suite reports as a failure, not a skip.
	 * - Returned once its document is interactive (`document.readyState` past `loading`), with the
	 *   page's settings applied to it as to the page (the emulated media, time zone, touch), and the
	 *   site's setup and page bundles running in it, as in any document the site serves.
	 * - Owned by this device: `popups.windows()` and `popups.answer()` never report or close it, and
	 *   its own calls (`call`, `press`, `fill`, `screenshot`) go to it, under the lease this device
	 *   is under (a lease's `opened` gives a lease; abandoning the scenario abandons both).
	 * - Its calls fail once it has closed (the page may close it itself: a sign-in handing its
	 *   session back). The page's own device is unaffected, and is where the steps carry on.
	 * - Closed by `reset()`, with the other windows a scenario left, so the next starts with one tab.
	 *
	 * While a scenario works in it, the suite sets `Context.active` to it, so a failure's evidence
	 * (screenshot, page source, trace) pictures the tab rather than the page behind it.
	 */
	opened?: (expect?: RegExp) => Promise<Device>;
	/** Opens an address as an installed app (desktop app window, Home Screen web app). */
	install?: (url: string) => Promise<Device>;
	/**
	 * What the browser puts around the page now, seen from outside the page: what an installed app opens
	 * without. Wherever there is `install`, except in a headless browser, which has no window to see.
	 */
	surroundings?: () => Promise<Surroundings>;
	/**
	 * After a failed scenario: what the browser's crashes left since the last collection (crash
	 * reports, logs), copied into `dir`. The suite asks the device itself, not a scenario's lease,
	 * which may have been abandoned.
	 */
	collectCrashes?: (dir: string) => Promise<void>;
	/**
	 * For each page error without a source, the script of the browser's own that threw it, where the
	 * browser's console names one (Safari and Firefox on iOS), else what the console said about then.
	 * Rejects where the console cannot be read.
	 */
	ownErrors?: (errors: readonly { at: number }[]) => Promise<Thrower[]>;
	/**
	 * Films the screen as the student sees it, bars included: ffmpeg on desktop, Appium's recorder on
	 * Android (one file per scenario, under its 30-minute cap), simctl on iOS.
	 */
	film?: {
		start(file: string): Promise<void>;
		stop(): Promise<void>;
	};
}
