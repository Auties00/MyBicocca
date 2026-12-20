// One interface for every browser the suite drives: desktop browsers through WebDriver (BiDi where
// offered), Android browsers through Appium with chromedriver or geckodriver, Safari on iOS through
// XCUITest with the in-page probe. The suite is written once against it.
//
// Rules for every implementation:
// - Native first: presses, typing and swipes go through the device's own input where it has one
//   (XCUITest, UiAutomator2, WebDriver actions), never by dispatching events in the page.
// - A press is proven: on phones the marker pixels the page paints must be found in a screenshot
//   at the predicted place before the tap, and gone after (src/devices/native.ts).
// - Nothing here retries a check. A device may restart a browser that died (`restart`), and the
//   suite carries on from the next scenario; the check that saw it die fails.
// - What a device cannot do is absent (an optional member left undefined), so the suite can skip
//   with a reason instead of failing.
import type { PageApi } from '../page/index.ts';

/** Who and what the run is about, for the report and the comment. */
export interface DeviceInfo {
	platform: 'desktop' | 'ios' | 'android';
	/** `chrome`, `msedge`, `firefox`, `safari`, `samsung`, `edge`, `brave`, `vivaldi`, `opera`. */
	browser: string;
	/** The browser's own version, as it reports it. */
	version: string;
	/** For browsers built on another engine: the engine and its version (`Chromium 138`). */
	engine?: string;
	/** The device or system: `iPhone 16 Pro`, `Pixel 5 · API 35`, `Windows Server 2025`. */
	device: string;
	/** The screen as configured: size, density, navigation mode, text size, theme. */
	screen: string;
	/** Whether presses are touches. */
	touch: boolean;
}

/** Why the device stopped answering: the browser or its driver died. */
export class DeviceDied extends Error {
	override name = 'DeviceDied';
}

/** A point on the screen in device pixels of the screenshot. */
export interface Point {
	x: number;
	y: number;
}

export interface Device {
	readonly info: DeviceInfo;

	/** Loads an address in the browser's own tab, waiting for the document to be interactive. */
	open(url: string): Promise<void>;
	/** Calls a function of the page's bundle (`window.__ci`) and returns its result. */
	call<K extends keyof PageApi>(
		name: K,
		...args: Parameters<PageApi[K]>
	): Promise<Awaited<ReturnType<PageApi[K]>>>;

	/** Presses the control `seek` finds, natively, and proves the press landed on it. */
	press(what: { css: string; text?: string }): Promise<void>;
	/** Presses the field, types the text with the device's keyboard. */
	fill(what: { css: string }, text: string): Promise<void>;
	/** One key: `Enter`, `Escape`, `Tab`, `Backspace`, or a character. */
	key(key: string): Promise<void>;
	/** A native drag from one point to another, in screenshot pixels. */
	swipe(from: Point, to: Point, ms?: number): Promise<void>;
	/** The whole screen as PNG: on phones with the browser's bars and the system's. */
	screenshot(): Promise<Buffer>;

	/** Whether the browser still answers. */
	alive(): Promise<boolean>;
	/** Starts the browser again after it died, on a blank page. */
	restart(): Promise<void>;
	/** Ends the session and the browser. */
	close(): Promise<void>;

	/** Desktop: the window's inner size, and the page zoom. */
	window?: {
		resize(width: number, height: number): Promise<void>;
		zoom(factor: number): Promise<void>;
	};
	/** Phones and tablets: turning the device. */
	orientation?: {
		get(): Promise<'portrait' | 'landscape'>;
		set(to: 'portrait' | 'landscape'): Promise<void>;
	};
	/** Phones and tablets: the on-screen keyboard. */
	keyboard?: {
		shown(): Promise<boolean>;
		hide(): Promise<void>;
	};
	/** The browser's own bars over the page: where they are, and folding them away by a swipe. */
	bars?: {
		/** Screenshot pixels the browser's and system's bars take at the top and bottom. */
		measure(): Promise<{ top: number; bottom: number }>;
		/** Swipes the page so that bars that fold, fold. Returns whether they did. */
		fold(): Promise<boolean>;
	};
	/**
	 * The browser's or system's own windows over the page (offers, permission prompts). Prevented
	 * before the run; `answer` declines any that still came and names it, for one warning at the
	 * end of the run.
	 */
	popups?: {
		answer(): Promise<string[]>;
	};
	/** Opens an address as an installed app: desktop app window, or a Home Screen web app. */
	install?: (url: string) => Promise<Device>;
	/**
	 * Films the screen as the student sees it, browser bars included: ffmpeg on desktop, the
	 * emulator's or simulator's own recorder on phones. `stop` resolves once the MP4 is complete.
	 */
	film?: {
		start(file: string): Promise<void>;
		stop(): Promise<void>;
	};
}
