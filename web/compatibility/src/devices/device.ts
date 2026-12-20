// One interface for every browser the suite drives: desktop browsers through WebDriver (BiDi where
// offered), Android browsers through Appium (chromedriver or geckodriver; the in-page probe where a
// browser has no driver yet), Safari and in-app views on iOS through XCUITest and Appium's web
// context. The suite is written once against it.
//
// Rules for every implementation:
// - Native first: presses, typing and swipes go through the device's own input where it has one
//   (XCUITest, UiAutomator2, WebDriver actions), never by dispatching events in the page.
// - A press on a phone is proven: the marker pixels the page paints are found in a screenshot inside
//   the predicted box before the tap, and are gone after it (devices/native.ts).
// - Nothing here retries a check. `restart` brings a dead browser back, rebooting the emulator or
//   simulator when its graphics went with it; the suite then carries on with the next scenario.
// - What a device cannot do is absent (an optional member left undefined), so the suite skips with a
//   reason instead of failing.
// - Popups are prevented while provisioning; `popups.answer` is only the fallback.
import type { PageApi } from '../page/index.ts';

/** Who and what the run is about, for the report and the comment. */
export interface DeviceInfo {
	platform: 'desktop' | 'ios' | 'android';
	/** `chrome`, `msedge`, `firefox`, `safari`, `samsung`, `edge`, `opera`, `brave`, `vivaldi`, `customtabs`, `webview`, `sfsafariviewcontroller`, `wkwebview`. */
	browser: string;
	/** The browser's own version, as it reports it. */
	browserVersion: string;
	/** For browsers built on another's engine: the engine and its version (`Chromium 138`). */
	engine?: string;
	/** The system and its version: `iOS 18.5`, `Android 15 (API 35)`, `Windows Server 2025`, `macOS 15`. */
	system: string;
	/** The device: `iPhone 16 Pro`, `Pixel 5`, or the runner for desktops. */
	device: string;
	/** The screen as configured, in words: size, density, navigation, text size, theme. */
	screen: string;
	/** Whether presses are touches. */
	touch: boolean;
}

/** Thrown when the browser or its driver stopped answering. */
export class DeviceDied extends Error {
	override name = 'DeviceDied';
}

/** A point on the screen in pixels of a `screen` screenshot. */
export interface Point {
	x: number;
	y: number;
}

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
}

export interface CallOptions {
	/** How long the call may take; the default is 30 s. The width sweep needs minutes. */
	timeout?: number;
}

export interface Device {
	readonly info: DeviceInfo;

	/** Loads an address in the browser's tab and waits until the document is interactive. */
	open(url: string): Promise<void>;
	back(): Promise<void>;
	forward(): Promise<void>;
	reload(): Promise<void>;
	/**
	 * Calls a function of the page's bundle (`window.__ci`). Arguments and results are JSON. When
	 * the document unloads during the call, the call is made again in the next document, until the
	 * timeout; a browser that stopped answering throws DeviceDied.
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
	/** One key (`Enter`, `Escape`, `Tab`, `Backspace`, a character), where there is a keyboard with keys. */
	key?: (key: string) => Promise<void>;
	/** A native drag from one point to another, in screen pixels. */
	swipe(from: Point, to: Point, ms?: number): Promise<void>;
	/**
	 * PNG, upright. `viewport`: the page's viewport only, at its device pixel ratio (pictures, the
	 * restored-after-turning check). `screen`: everything the student sees, bars included.
	 */
	screenshot(of: 'viewport' | 'screen'): Promise<Buffer>;

	/** Applies settings; a browser that reads one only at launch is relaunched on the same page. */
	apply?: (settings: Partial<Settings>) => Promise<void>;
	/** Whether the browser still answers. */
	alive(): Promise<boolean>;
	/** Brings a dead browser back on a blank page, rebooting the device itself when needed. */
	restart(): Promise<void>;
	/** Ends the browser and starts it fresh at an address (an offline start, a cold launch). */
	reopen(url: string): Promise<void>;
	/** Ends the session and the browser. */
	close(): Promise<void>;

	/** Desktop, and windows of tablets that can be resized: the page's viewport size. */
	window?: {
		/** Emulated (CDP, BiDi, Firefox's frame script) where the real window cannot get that small. */
		resize(width: number, height: number, devicePixelRatio?: number): Promise<void>;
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
	};
	/** The browser's own bars over the page. */
	bars?: {
		/** Screen pixels the browser's and system's bars take at the top and bottom. */
		measure(): Promise<{ top: number; bottom: number }>;
		/** Swipes the page so that bars that fold, fold. Returns whether they did. */
		fold(): Promise<boolean>;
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
	};
	/** Slows the CPU by a factor (CDP on Chromium). */
	cpu?: (slowdown: number) => Promise<void>;
	/** The page as the browser prints it, as PDF. */
	print?: () => Promise<Buffer>;
	/** Opens an address as an installed app (desktop app window, Home Screen web app). */
	install?: (url: string) => Promise<Device>;
	/**
	 * Films the screen as the student sees it, bars included: ffmpeg on desktop, Appium's recorder on
	 * Android (one file per scenario, under its 30-minute cap), simctl on iOS.
	 */
	film?: {
		start(file: string): Promise<void>;
		stop(): Promise<void>;
	};
}
