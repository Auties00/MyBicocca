// One browser's settings (colour scheme, motion, forced colours, pointer, time zone, text, zoom) and
// its windows' viewports: each put in at once where the browser can (CDP on Chromium, BiDi on Firefox
// from 128) and otherwise read by the browser at its next start (`launchOnly`), which the device
// then relaunches for. A window on a screen grows to show a viewport larger than its page whole.
import { setTimeout as delay } from 'node:timers/promises';
import { HOME_TIME_ZONE, Unsupported, type Settings } from '../device.ts';
import { usesBidi } from '../bidi.ts';
import type { Engine } from './capabilities.ts';
import { barsOf, frameOf, sizeText, windowFor, type Bars } from './display.ts';
import { isUnsupported } from './errors.ts';
import { effectiveFontSize, fixedFontSize } from './prefs.ts';
import { FIREFOX_FRAME, metrics, scrollBar } from './scripts.ts';

type Session = WebdriverIO.Browser;

/** A Chromium window's emulated viewport (Emulation.setDeviceMetricsOverride). */
interface Override {
	width: number;
	height: number;
	deviceScaleFactor: number;
	mobile: false;
}

/** How long a start waits for a bar over its first page (Opera's), at most. */
export const BAR_LIMIT_MS = 3000;
/**
 * The least a bar over the page takes: what the bars measure differs by a pixel or two between window
 * sizes (Opera on Xvfb: 93, 94, 95), which is no bar coming or going (still taken for the page's place).
 */
const BAR_PX = 8;
/** How long the page's height must hold still once the bar came (it slides in). */
const STEADY_MS = 300;
/**
 * Bars higher than this no browser has (139 is the most measured, Chrome with its notice): the page has not
 * followed its window yet, and is given this long. A busy page held the height of the window before for more
 * than `STEADY_MS`, 713 pixels in one of 931 and then larger (Chrome 142, CI run 53129632384).
 */
const NO_BARS = 200;
const FOLLOWS_MS = 2500;
/**
 * How often a window is sized again for bars it did not know: once for a bar that came, and once more
 * where the bars take another pixel or two in the new size. Then a page still too short is an error.
 */
const CORRECTIONS = 2;
export type Viewport = { width: number; height: number; devicePixelRatio?: number };

/** How long Firefox's own answer to a new viewport is waited for before the page is asked for its size. */
const VIEWPORT_ANSWER_MS = 1000;
/** How long the page's size must hold still where its own size or ratio, which is not known, comes back. */
const VIEWPORT_STILL_MS = 1000;
/** How long a viewport may take in all. */
const VIEWPORT_LIMIT_MS = 30_000;

/**
 * Sets a Firefox window's viewport through BiDi; `null` gives the window's own back. Firefox sets it
 * at once but answers only when the page measures exactly what was asked, which it never does where
 * a side is no whole number of the screen's pixels (390 px at 125 %: 487.5; Firefox 162). Without an
 * answer the page is asked itself: it is there with the size and the ratio asked for, and where one of
 * them is the window's own (`null`), once what the page measures has held still for a second.
 */
export async function setViewport(
	s: Session,
	context: string,
	viewport: { width: number; height: number } | null,
	devicePixelRatio: number | null
) {
	let answer: { error?: unknown } | undefined;
	const asked = s.browsingContextSetViewport({ context, viewport, devicePixelRatio }).then(
		() => (answer = {}),
		(error: unknown) => (answer = { error })
	);
	const until = Date.now() + VIEWPORT_LIMIT_MS;
	let wait = VIEWPORT_ANSWER_MS;
	let last = '';
	let since = 0;
	for (;;) {
		const waited = new AbortController();
		await Promise.race([asked, delay(wait, undefined, { signal: waited.signal }).catch(() => {})]);
		waited.abort();
		if (answer) {
			// The driver's own error as it came: its name and words are what errors.ts goes by.
			// eslint-disable-next-line @typescript-eslint/only-throw-error
			if (answer.error !== undefined) throw answer.error;
			return;
		}
		const { width, height, ratio } = await metrics(s);
		const now = `${width}×${height} at ${ratio}`;
		if (now !== last) since = Date.now();
		const asIs =
			(!viewport || (width === viewport.width && height === viewport.height)) &&
			(devicePixelRatio === null || Math.abs(ratio - devicePixelRatio) < 0.01);
		if (asIs && ((viewport && devicePixelRatio !== null) || Date.now() - since >= VIEWPORT_STILL_MS)) return;
		if (Date.now() > until)
			throw Error(`Firefox did not take the viewport ${viewport ? `${viewport.width}×${viewport.height}` : 'of its window'} in ${VIEWPORT_LIMIT_MS / 1000} s: the page is ${now}`);
		last = now;
		wait = 250;
	}
}

/** What a scenario starts from when the configuration says nothing. */
export const DEFAULT_SETTINGS: Settings = {
	colorScheme: 'light',
	reducedMotion: false,
	forcedColors: false,
	timeZone: HOME_TIME_ZONE,
	textScale: 1,
	zoom: 100,
	pointer: 'fine',
	desktopSite: true,
	fontSize: 16,
	minimumFontSize: 0
};

/** Settings Chromium reads only at start; the rest change at once through CDP. */
const CHROMIUM_LAUNCH_ONLY: (keyof Settings)[] = ['minimumFontSize'];
/**
 * Vivaldi sends a page the profile's text sizes again with every new frame and view (`CommitSettings` in its
 * tabs_private_api.cc), over what `Page.setFontSizes` put there: its pages kept 19 px at twice the size (CI
 * run 51976516744), while the profile's minimum size reached them.
 */
const VIVALDI_LAUNCH_ONLY: (keyof Settings)[] = ['fontSize', 'textScale'];
/** Settings Firefox reads only from prefs at start: its text sizes, and every one before BiDi. */
const FIREFOX_LAUNCH_ONLY: (keyof Settings)[] = ['fontSize', 'textScale', 'minimumFontSize'];
const FIREFOX_EMULATED: (keyof Settings)[] = [
	'colorScheme',
	'reducedMotion',
	'forcedColors',
	'pointer',
	'timeZone'
];

/** What settings and sizes need of a window of the browser. */
interface SettingsWindow {
	readonly engine: Engine;
	readonly handle: string;
	/** The window's usual size. */
	readonly usual: { width: number; height: number };
	readonly headless: boolean;
	/**
	 * Where the viewport starts in the window, in CSS pixels: the browser's bars, measured at start and
	 * again as a window is sized for a viewport (input.ts follows the latest).
	 */
	viewportOffset: Bars;
	/** The viewport this window was sized to; undefined: the usual one. */
	viewport?: Viewport;
	live(): Session;
	/** The session, with this window the current one. */
	on(): Promise<Session>;
	cdp<T = unknown>(command: string, params?: object): Promise<T>;
	/** Chromium: the suite's own DevTools connection to this window, beside the driver's. */
	devtools?(): Promise<{ send<T>(method: string, params?: object, timeout?: number): Promise<T> }>;
	/** Writes a line in the run's log (a bar that came or went). */
	note?(text: string): void;
}

/** The oldest Chromium seen to apply DevTools' forced-colors override: 106 does, 91 does not. */
export const FORCED_COLORS_OLDEST_CHROMIUM = 106;

/**
 * A Chromium whose pages still match (forced-colors: none) after DevTools' override. Chrome 91 knows
 * the media feature and takes the override without a word, yet does not apply it (91 tried, 106, 109,
 * 113, 114, 115, 120, 125 and 159 apply it): there, nothing to test with. Any later one: a failure.
 */
export function forcedColorsNotApplied(major: number | undefined): Error {
	const what = "DevTools' forced-colors override was taken but not applied: the page still matches (forced-colors: none)";
	return major !== undefined && major < FORCED_COLORS_OLDEST_CHROMIUM
		? new Unsupported(`Chromium ${major}: ${what}`)
		: Error(`Chromium ${major ?? '(version unknown)'}: ${what}`);
}

/** The settings of one browser, shared by its windows. */
export class BrowserSettings {
	readonly #engine: Engine;
	readonly #defaults: Settings;
	/** Whether this is a Firefox that overrides settings through BiDi. */
	readonly #bidiFirefox: boolean;
	/** The engine's major version, when known before the start. */
	readonly #major: number | undefined;
	current: Settings;
	/** The settings this browser reads only at start: a change to one relaunches it. */
	readonly launchOnly = new Set<keyof Settings>();
	/** Firefox: the settings its BiDi overrides as media features. */
	readonly #overridable = new Set<keyof Settings>();
	/** The page's pixel ratio at zoom 100 with no size asked for. */
	baseRatio: number;
	/** Safari's real windows: the smallest inner size the system lets a window have. */
	min = { width: 1, height: 1 };
	/**
	 * The room of a scroll bar that takes any, in Safari, whose media queries leave it out (bugs.webkit.org
	 * 52653): its windows are that much wider, so that they count the width asked for. A page without the bar
	 * counts those few pixels too: of the sizes asked for, only 1366 has a step of the app that near above it
	 * (1376, the services). 0 in every other browser.
	 */
	bar = 0;
	/**
	 * The screen less the taskbar (or Dock and menu bar), in the windows' CSS pixels, measured at the
	 * start of a browser whose window is on a screen; undefined: no window to grow (headless, an
	 * installed app's own browser).
	 */
	room?: { x: number; y: number; width: number; height: number };

	constructor(engine: Engine, major: number | undefined, settings: Partial<Settings> | undefined, scale: number, browser?: string) {
		this.#engine = engine;
		this.#major = major;
		this.#defaults = { ...DEFAULT_SETTINGS, ...settings };
		this.current = { ...this.#defaults };
		this.baseRatio = scale;
		this.#bidiFirefox = engine === 'firefox' && usesBidi('firefox', major);
		for (const key of engine === 'chromium'
			? CHROMIUM_LAUNCH_ONLY
			: engine === 'firefox'
				? FIREFOX_LAUNCH_ONLY
				: [])
			this.launchOnly.add(key);
		if (browser === 'vivaldi') for (const key of VIVALDI_LAUNCH_ONLY) this.launchOnly.add(key);
		if (engine === 'firefox' && !this.#bidiFirefox)
			for (const key of FIREFOX_EMULATED) this.launchOnly.add(key);
	}

	/** Puts every runtime setting into a window as they stand. */
	async emulate(w: SettingsWindow) {
		const s = this.current;
		const launchOnly = this.launchOnly;
		if (w.engine === 'chromium') {
			await w.cdp('Emulation.setEmulatedMedia', {
				media: '',
				features: [
					{ name: 'prefers-color-scheme', value: s.colorScheme },
					{ name: 'prefers-reduced-motion', value: s.reducedMotion ? 'reduce' : 'no-preference' },
					{ name: 'forced-colors', value: s.forcedColors ? 'active' : 'none' }
				]
			});
			if (s.forcedColors) {
				const seen = await w.cdp<{ result?: { value?: unknown } }>('Runtime.evaluate', {
					expression: "matchMedia('(forced-colors: active)').matches",
					returnByValue: true
				});
				if (seen.result?.value !== true) throw forcedColorsNotApplied(this.#major);
			}
			try {
				await w.cdp('Emulation.setTimezoneOverride', { timezoneId: s.timeZone });
			} catch (error) {
				// Chrome 91 and 109 keep one time zone override per renderer process (CI run 51100995406),
				// and a tab the page opened shares its opener's: the override is the opener's already. It
				// must be the one asked for.
				if (!/Timezone override is already in effect/i.test(String(error))) throw error;
				const zone = await w.cdp<{ result?: { value?: unknown } }>('Runtime.evaluate', {
					expression: 'Intl.DateTimeFormat().resolvedOptions().timeZone',
					returnByValue: true
				});
				if (zone.result?.value !== s.timeZone)
					throw Error(`The window's time zone is ${String(zone.result?.value)}, not ${s.timeZone}, and another override holds it`, { cause: error });
			}
			const coarse = s.pointer === 'coarse';
			const touch = { enabled: coarse, ...(coarse && { maxTouchPoints: 5 }) };
			// Through the suite's own connection, which holds it while the window lives: sent through
			// chromedriver 128 to 139, the touch screen is gone at the next navigation (the page sees
			// a fine pointer with hover again), whereas its other overrides stay.
			if (w.devtools) await (await w.devtools()).send('Emulation.setTouchEmulationEnabled', touch, 30_000);
			else await w.cdp('Emulation.setTouchEmulationEnabled', touch);
			if (!launchOnly.has('fontSize'))
				try {
					const standard = effectiveFontSize(s);
					await w.cdp('Page.setFontSizes', {
						fontSizes: { standard, fixed: fixedFontSize(standard) }
					});
				} catch (error) {
					if (!isUnsupported(error) && !/not found|wasn't found/i.test(String(error))) throw error;
					// This release sets them in its profile only, at start.
					launchOnly.add('fontSize');
					launchOnly.add('textScale');
				}
		}
		const session = w.live();
		if (w.engine === 'firefox' && session.isBidi) {
			const contexts = [w.handle];
			// Each media feature this Firefox overrides through BiDi, found out once per feature: the
			// others it reads from prefs, at start (Firefox 162 overrides the colour scheme only).
			const coarse = s.pointer === 'coarse';
			const features: Partial<Record<keyof Settings, Record<string, string>>> = {
				colorScheme: { 'prefers-color-scheme': s.colorScheme },
				reducedMotion: { 'prefers-reduced-motion': s.reducedMotion ? 'reduce' : 'no-preference' },
				forcedColors: { 'forced-colors': s.forcedColors ? 'active' : 'none' },
				pointer: {
					pointer: coarse ? 'coarse' : 'fine',
					'any-pointer': coarse ? 'coarse' : 'fine',
					hover: coarse ? 'none' : 'hover',
					'any-hover': coarse ? 'none' : 'hover'
				}
			};
			const known = this.#overridable;
			for (const key of Object.keys(features) as (keyof Settings)[]) {
				if (launchOnly.has(key) || known.has(key)) continue;
				try {
					await session.emulationSetMediaFeaturesOverride({
						features: features[key] as never,
						contexts
					});
					known.add(key);
				} catch (error) {
					if (!isUnsupported(error) && !/invalid argument/i.test(String(error))) throw error;
					launchOnly.add(key);
				}
			}
			const all = Object.assign({}, ...[...known].map((key) => features[key]));
			if (known.size)
				await session.emulationSetMediaFeaturesOverride({ features: all as never, contexts });
			if (!launchOnly.has('timeZone'))
				try {
					await session.emulationSetTimezoneOverride({ timezone: s.timeZone, contexts });
				} catch (error) {
					if (!isUnsupported(error)) throw error;
					launchOnly.add('timeZone');
				}
		}
	}

	/** Applies settings in a window; `relaunch` starts the browser again for one it reads only at start. */
	async change(w: SettingsWindow, settings: Partial<Settings>, relaunch: () => Promise<void>) {
		if (this.#engine === 'safari')
			throw new Unsupported('Safari has no settings WebDriver can apply');
		// A desktop browser shows the desktop site: there is no mobile site to ask for.
		if (settings.desktopSite === false)
			throw new Unsupported('A desktop browser has no mobile site to request');
		const before = this.current;
		const next = { ...before, ...settings };
		const changed = (Object.keys(next) as (keyof Settings)[]).filter((k) => next[k] !== before[k]);
		if (!changed.length) return;
		this.current = next;
		if (changed.some((k) => this.launchOnly.has(k))) return relaunch();
		await this.emulate(w);
		if (changed.includes('zoom')) await this.resize(w, w.viewport);
		// A setting found to be launch-only just now: the browser reads it at start.
		if (changed.some((k) => this.launchOnly.has(k))) await relaunch();
	}

	/** Back to the configuration's settings; returns whether one the browser reads only at start changed. */
	restore(): boolean {
		const before = this.current;
		this.current = { ...this.#defaults };
		return (Object.keys(before) as (keyof Settings)[]).some(
			(k) => before[k] !== this.current[k] && this.launchOnly.has(k)
		);
	}

	/**
	 * Back to the configuration's settings for a browser started afresh: a Firefox that overrides
	 * them through BiDi tries again those its last session could not.
	 */
	afresh() {
		this.current = { ...this.#defaults };
		this.#emulating.clear();
		if (this.#bidiFirefox)
			for (const key of FIREFOX_EMULATED) if (!this.#overridable.has(key)) this.launchOnly.delete(key);
	}

	/** The viewport as the page lays out at the current zoom: the browser's zoom gives it a smaller or larger window. */
	zoomed(viewport: Viewport): Required<Viewport> {
		const zoom = this.current.zoom / 100;
		return {
			width: Math.max(1, Math.round(viewport.width / zoom)),
			height: Math.max(1, Math.round(viewport.height / zoom)),
			devicePixelRatio: (viewport.devicePixelRatio ?? this.baseRatio) * zoom
		};
	}

	/** Sizes a window's viewport; `undefined` puts the usual window back. */
	async resize(w: SettingsWindow, viewport: Viewport | undefined) {
		const s = await w.on();
		const zoom = this.current.zoom;
		// The window less the browser's bars is what the page gets; zoom needs a size to divide.
		const asked =
			viewport ?? (zoom !== 100 ? { width: w.usual.width, height: w.usual.height - 80 } : undefined);
		if (w.engine === 'safari') {
			if (!viewport) {
				await s.setWindowRect(null, null, w.usual.width, w.usual.height);
				w.viewport = undefined;
				return;
			}
			const { ratio } = await metrics(s);
			if (viewport.devicePixelRatio && viewport.devicePixelRatio !== ratio)
				throw new Unsupported(`Safari's windows keep the screen's pixel ratio (${ratio})`);
			const min = this.min;
			if (viewport.width < min.width || viewport.height < min.height)
				throw new Unsupported(`Safari's window cannot get smaller than ${min.width}×${min.height}`);
			const wide = viewport.width + this.bar;
			// The window holds the browser's own bars as well: grown by what they take.
			await s.setWindowRect(null, null, wide, viewport.height);
			const { width, height } = await metrics(s);
			if (width !== wide || height !== viewport.height)
				await s.setWindowRect(null, null, wide * 2 - width, viewport.height * 2 - height);
			w.viewport = viewport;
			return;
		}
		w.viewport = viewport;
		const z = asked && this.zoomed(asked);
		if (w.engine === 'chromium') {
			const onScreen = !!this.room && !w.headless;
			// Where the page shows at the window's own size, the bars read before: a bar the browser
			// put up after the start (Opera's "Aiutaci a migliorare Opera", Chromium's own) is counted.
			if (onScreen && !this.#emulating.has(w.handle)) await this.#measureBars(w, s);
			await this.fit(w, s, z);
			if (!z) {
				await w.cdp('Emulation.clearDeviceMetricsOverride');
				this.#emulating.delete(w.handle);
				if (onScreen) await this.#measureBars(w, s);
				return;
			}
			// 0: the screen's own ratio.
			const deviceScaleFactor =
				asked?.devicePixelRatio === undefined && zoom === 100 ? 0 : z.devicePixelRatio;
			if (onScreen) await this.#shownWhole(w, s, z, deviceScaleFactor);
			const override: Override = { width: z.width, height: z.height, deviceScaleFactor, mobile: false };
			await w.cdp('Emulation.setDeviceMetricsOverride', override);
			this.#emulating.set(w.handle, override);
			return;
		}
		if (s.isBidi) {
			await this.fit(w, s, z);
			const ratio = z && (asked?.devicePixelRatio !== undefined || zoom !== 100) ? z.devicePixelRatio : null;
			await setViewport(s, w.handle, z ? { width: z.width, height: z.height } : null, ratio);
			return;
		}
		// Firefox before 128: a window larger than the frame, so that the frame alone sizes the page
		// (on a screen, the frame's whole window, as far as the screen allows).
		if (this.room && !w.headless) await this.fit(w, s, z);
		else if (z) await s.setWindowRect(null, null, Math.max(z.width, 1280) + 50, z.height + 200);
		await s.setMozContext('chrome');
		try {
			await s.executeScript(FIREFOX_FRAME, [
				z?.width ?? 0,
				z?.height ?? 0,
				z ? z.devicePixelRatio : this.baseRatio
			]);
		} finally {
			await s.setMozContext('content');
		}
	}

	/**
	 * Sizes a window on a screen for the viewport it is about to show, in CSS pixels as the page lays
	 * out (the window's own, as input.ts maps them): the usual window where its page holds the
	 * viewport, else one grown to show it whole below the bars, as far as the screen's room allows;
	 * the usual window again once no viewport is asked for. Before the viewport changes, so that the
	 * page never lays out at the window's passing size. A viewport the room cannot hold stays clipped:
	 * input.ts names it where a control must be found on the screen.
	 */
	async fit(w: SettingsWindow, s: Session, viewport: { width: number; height: number } | undefined) {
		const room = this.room;
		if (!room || w.headless) return;
		const usual = w.usual;
		const need = viewport ? windowFor(viewport, frameOf(w.viewportOffset)) : usual;
		const width = Math.max(usual.width, Math.min(room.width, need.width));
		const height = Math.max(usual.height, Math.min(room.height, need.height));
		const rect = await s.getWindowRect();
		if (Math.abs(rect.width - width) < 1 && Math.abs(rect.height - height) < 1) return;
		await s.setWindowRect(room.x, room.y, width, height);
	}

	/**
	 * The windows whose page shows an emulated viewport (Chromium), with the override each has: the
	 * page reads its size, not the window's.
	 */
	readonly #emulating = new Map<string, Override>();

	/** The browser's bars again, from the page at the window's own size (Chromium, no viewport emulated). */
	async #measureBars(w: SettingsWindow, s: Session) {
		const { bars } = await this.#steady(w, async () => {
			const rect = await s.getWindowRect();
			const page = await metrics(s);
			return { rect, height: page.height, bars: barsOf(rect, page) };
		});
		this.#barsNow(w, bars);
	}

	/**
	 * Reads the window and its page. A page can answer with a height that is not yet its window's (the
	 * first window after a start: bars of 810 pixels, then 20, then the 87 there were all along): bars
	 * that seem to have moved are read until they have held still `STEADY_MS`, by a pixel too: Opera's
	 * strip slides in again with every start and tab and often a new page, and read halfway (71, then 75
	 * of 93) it left the page 796 of its 800 pixels (CI run 52150353281). Bars where they were cost the
	 * one reading.
	 */
	async #steady<T extends { rect: { height: number }; height: number; bars: Bars }>(
		w: SettingsWindow,
		read: () => Promise<T>
	): Promise<T> {
		const was = w.viewportOffset;
		const moved = ({ bars }: T) =>
			Math.abs(bars.top - was.top) >= 1 || Math.abs(bars.left - was.left) >= 1;
		let seen = await read();
		const tops = [seen.bars.top];
		const start = Date.now();
		const enough = ({ bars }: T) => (bars.top > NO_BARS ? FOLLOWS_MS : STEADY_MS);
		for (let still = start; moved(seen) && Date.now() - still < enough(seen); ) {
			if (Date.now() - start >= BAR_LIMIT_MS)
				throw Error(
					`The browser's bars over the page never held still for ${enough(seen)} ms in ${BAR_LIMIT_MS / 1000} s: ${was.top} CSS pixels at the top when last measured, then ${tops.join(', ')}`
				);
			await delay(100);
			const next = await read();
			if (next.rect.height !== seen.rect.height || next.height !== seen.height) still = Date.now();
			if (next.bars.top !== seen.bars.top) tops.push(next.bars.top);
			seen = next;
		}
		return seen;
	}

	/** New bars for the window, named in the log where they moved since the last reading. */
	#barsNow(w: SettingsWindow, bars: Bars) {
		const was = w.viewportOffset;
		if (Math.abs(bars.top - was.top) >= BAR_PX || Math.abs(bars.left - was.left) >= BAR_PX)
			w.note?.(
				`the browser's bars over the page are ${bars.left} and ${bars.top} CSS pixels at the side and top, ${was.left} and ${was.top} when last measured: a bar came or went since`
			);
		w.viewportOffset = bars;
	}

	/**
	 * The page's real height in its window (Chromium on a screen): with a viewport emulated, read with
	 * the emulated height let go a moment (input.ts' `clipped`, after a control was not found on the
	 * screen: a bar that came since the window was sized takes some of it).
	 */
	async shownHeight(w: SettingsWindow): Promise<number> {
		const s = await w.on();
		const override = this.#emulating.get(w.handle);
		if (!override) return (await metrics(s)).height;
		await w.cdp('Emulation.setDeviceMetricsOverride', { ...override, height: 0 });
		try {
			return (await metrics(s)).height;
		} finally {
			await w.cdp('Emulation.setDeviceMetricsOverride', override);
		}
	}

	/**
	 * Waits for a bar the browser puts over the page after its first web page (Opera's "Aiutaci a
	 * migliorare Opera", which never shows on the blank tab where the start measured the bars): leaves
	 * as soon as the bar has come and the page's height has held still `STEADY_MS`, or after `limit`;
	 * the window is then sized again for its viewport. Says what it saw, for the start's notes.
	 */
	async settleBars(w: SettingsWindow, limit = BAR_LIMIT_MS): Promise<{ came: boolean; from: number; to: number; ms: number }> {
		const s = await w.on();
		const override = this.#emulating.get(w.handle);
		const from = w.viewportOffset.top;
		const start = Date.now();
		let last: Bars | undefined;
		let still = start;
		let came = false;
		if (override) await w.cdp('Emulation.setDeviceMetricsOverride', { ...override, height: 0 });
		for (;;) {
			const rect = await s.getWindowRect();
			const page = await metrics(s);
			const bars = override ? barsOf(rect, { height: page.height }, w.viewportOffset.left) : barsOf(rect, page);
			const now = Date.now();
			if (bars.top - from >= BAR_PX) came = true;
			if (!last || Math.abs(bars.top - last.top) >= 1) still = now;
			last = bars;
			if ((came && now - still >= STEADY_MS) || now - start >= limit) break;
			await delay(100);
		}
		w.viewportOffset = last;
		// Sized again for the viewport, and emulated as it was (the reading let its height go).
		if (override) await this.resize(w, w.viewport);
		return { came, from, to: last!.top, ms: Date.now() - start };
	}

	/**
	 * After the window is sized for an emulated viewport: the page's real height in it, read with the
	 * viewport's width emulated and its height let go (0: the window's own), as an emulated height is
	 * all the page reads otherwise. A bar that came since the last reading (one that came while a
	 * viewport was emulated) is counted and the window sized again; a page that still shows less than
	 * the viewport's height where the screen's room would hold more is an error, never a clipped pass.
	 * The page lays out a moment at that height, with the viewport's width: no taller than the window.
	 */
	async #shownWhole(w: SettingsWindow, s: Session, z: Required<Viewport>, deviceScaleFactor: number) {
		for (let left = CORRECTIONS; ; left--) {
			await w.cdp('Emulation.setDeviceMetricsOverride', { width: z.width, height: 0, deviceScaleFactor, mobile: false });
			const { rect, height, bars } = await this.#steady(w, async () => {
				const rect = await s.getWindowRect();
				const { height } = await metrics(s);
				return { rect, height, bars: barsOf(rect, { height }, w.viewportOffset.left) };
			});
			const moved = Math.abs(bars.top - w.viewportOffset.top) >= 1;
			if (moved) this.#barsNow(w, bars);
			if (moved && left) {
				await this.fit(w, s, z);
				continue;
			}
			const room = this.room!;
			if (height + 1 < z.height && rect.height + 1 < room.height)
				throw Error(
					`The page shows ${height} of the ${sizeText(z)} viewport's ${z.height} CSS pixels of height in its ${sizeText(rect)} window, below the browser's bars (${bars.left} and ${bars.top}), though the screen's ${sizeText(room)} besides the taskbar would hold it: asked ${z.height}, shown ${height}`
				);
			return;
		}
	}

	/** Safari's real windows: measures the smallest, the screen's pixel ratio, and a scroll bar's room. */
	async measureMin(s: Session) {
		await s.setWindowRect(null, null, 1, 1).catch(() => {});
		const { width, height, ratio } = await metrics(s);
		this.min = { width, height };
		this.baseRatio = ratio;
		this.bar = await scrollBar(s);
	}
}
