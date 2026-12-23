// One browser's settings (colour scheme, motion, forced colours, pointer, time zone, text, zoom) and
// its windows' viewports: each put in at once where the browser can (CDP on Chromium, BiDi on Firefox
// from 128) and otherwise read by the browser at its next start (`launchOnly`), which the device
// then relaunches for. A window on a screen grows to show a viewport larger than its page whole.
import { HOME_TIME_ZONE, Unsupported, type Settings } from '../device.ts';
import { usesBidi, type Engine } from './capabilities.ts';
import { frameOf, windowFor, type Bars } from './display.ts';
import { isUnsupported } from './errors.ts';
import { effectiveFontSize, fixedFontSize } from './prefs.ts';
import { FIREFOX_FRAME, metrics } from './scripts.ts';

type Session = WebdriverIO.Browser;
export type Viewport = { width: number; height: number; devicePixelRatio?: number };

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
	/** Where the viewport starts in the window, in CSS pixels: the browser's bars, measured at start. */
	readonly viewportOffset: Bars;
	/** The viewport this window was sized to; undefined: the usual one. */
	viewport?: Viewport;
	live(): Session;
	/** The session, with this window the current one. */
	on(): Promise<Session>;
	cdp<T = unknown>(command: string, params?: object): Promise<T>;
	/** Chromium: the suite's own DevTools connection to this window, beside the driver's. */
	devtools?(): Promise<{ send<T>(method: string, params?: object, timeout?: number): Promise<T> }>;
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
	 * The screen less the taskbar (or Dock and menu bar), in the windows' CSS pixels, measured at the
	 * start of a browser whose window is on a screen; undefined: no window to grow (headless, an
	 * installed app's own browser).
	 */
	room?: { x: number; y: number; width: number; height: number };

	constructor(engine: Engine, major: number | undefined, settings: Partial<Settings> | undefined, scale: number) {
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
			// The window holds the browser's own bars as well: grown by what they take.
			await s.setWindowRect(null, null, viewport.width, viewport.height);
			const { width, height } = await metrics(s);
			if (width !== viewport.width || height !== viewport.height)
				await s.setWindowRect(null, null, viewport.width * 2 - width, viewport.height * 2 - height);
			w.viewport = viewport;
			return;
		}
		w.viewport = viewport;
		const z = asked && this.zoomed(asked);
		if (w.engine === 'chromium') {
			await this.fit(w, s, z);
			if (!z) return void (await w.cdp('Emulation.clearDeviceMetricsOverride'));
			await w.cdp('Emulation.setDeviceMetricsOverride', {
				width: z.width,
				height: z.height,
				// 0: the screen's own ratio.
				deviceScaleFactor:
					asked?.devicePixelRatio === undefined && zoom === 100 ? 0 : z.devicePixelRatio,
				mobile: false
			});
			return;
		}
		if (s.isBidi) {
			await this.fit(w, s, z);
			await s.browsingContextSetViewport({
				context: w.handle,
				viewport: z ? { width: z.width, height: z.height } : null,
				devicePixelRatio:
					z && (asked?.devicePixelRatio !== undefined || zoom !== 100) ? z.devicePixelRatio : null
			});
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

	/** Safari's real windows: measures the smallest, and the screen's pixel ratio. */
	async measureMin(s: Session, usual: { width: number; height: number }) {
		await s.setWindowRect(null, null, 1, 1).catch(() => {});
		const { width, height, ratio } = await metrics(s);
		this.min = { width, height };
		this.baseRatio = ratio;
		await s.setWindowRect(0, 0, usual.width, usual.height);
	}
}
