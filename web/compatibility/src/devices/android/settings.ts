// The settings of the system and of the browser a scenario changes, and that the page sees them.
import { androidTextMax, chrome138, noSystemDark } from '../../config/android.ts';
import type { PageApi } from '../../page/index.ts';
import { DeviceFault, HOME_TIME_ZONE, Unsupported, type Device, type DeviceInfo, type Settings } from '../device.ts';
import type { Emulator } from './adb.ts';
import type { BrowserApp } from './browsers.ts';
import type { AndroidSetup, Common, Notes } from './parts.ts';
import { chromeTheme, chromeZoom, chromeZoomFor, desktopSite, firefoxAutomaticFonts, systemDarkTheme, type BrowserUi } from './browserUi.ts';
import { apiLevel } from './pins.ts';
import type { PageChannel } from './page.ts';
import { keptScheme, schemeSeen } from './keptScheme.ts';
import { setTimeZone } from './provision.ts';
import { unsupported } from './screen.ts';
import { resumedPackage } from './ui.ts';
import { Tabs } from './page/tabs.ts';
import type { Dialogs } from './screen/dialogs.ts';

/** What the page reports of the settings it sees (prefers-color-scheme, reduced motion…). */
type Appearance = Awaited<ReturnType<PageApi['appearance']>>;
/** A setting of the system the page did not see in time, with what it saw last. */
const unseen = (what: string, seen: Appearance) => Error(`The page did not see the new ${what}: ${JSON.stringify(seen)}`);

/** What they ask of the device. */
interface DeviceSettingsNeeds {
	readonly tabs: Pick<Tabs, 'followRebuiltTab'>;
	readonly dialogs: Pick<Dialogs, 'answer'>;
	/** The browser's own UI, as browserUi.ts drives it. */
	readonly ui: BrowserUi;
	pkg(): string;
	/** The command that brings the browser to an address. */
	intent(url: string, fresh: boolean): string[];
	channel(): PageChannel;
	reopen(url: string): Promise<void>;
	sleep(ms: number): Promise<void>;
	call: Device['call'];
}

/** What the device is set to now, and what it goes back to. */
export class DeviceSettings {
	readonly #setup: AndroidSetup;
	readonly #e: Emulator;
	readonly #app?: BrowserApp;
	readonly info: DeviceInfo;
	readonly #notes: Notes;
	readonly #d: DeviceSettingsNeeds;
	/** Whether Android's dark mode was read since the last change that failed, or since a reboot (`apply`). */
	schemeRead = false;
	/** What the device is set to now, so a reset only changes what a scenario changed. */
	state: Settings;
	/**
	 * Whether the browser asks for the desktop site on its own, as its first page found (`boot`): Firefox
	 * 152 does on a tablet's and an unfolded foldable's screen (android-36-tablet-firefox-1, CI runs
	 * 51860219095 and 51889561023: "X11; Linux x86_64" before any switch). That is what a student gets,
	 * so it is the target's default, which every reset puts back. Read on the screen as configured: a
	 * closed foldable's browser asks as a phone's does. False where no page can be asked (driving
	 * 'native', the API 28 image's Chrome 69), which no scenario switches.
	 */
	desktopDefault = false;
	/** Whether Firefox's automatic font sizing was checked to be on. */
	#automaticFonts = false;

	constructor(common: Common, device: DeviceSettingsNeeds) {
		this.#setup = common.setup;
		this.#e = common.e;
		this.#app = common.app;
		this.info = common.info;
		this.#notes = common.notes;
		this.#d = device;
		this.state = this.defaults();
	}

	defaults(): Settings {
		return {
			colorScheme: this.#setup.screen.dark ? 'dark' : 'light',
			reducedMotion: false,
			forcedColors: false,
			timeZone: HOME_TIME_ZONE,
			textScale: this.#setup.screen.text,
			zoom: 100,
			pointer: 'coarse',
			desktopSite: this.desktopDefault,
			fontSize: 16,
			minimumFontSize: 0
		};
	}

	readonly apply = async (settings: Partial<Settings>): Promise<void> => {
		const missing = unsupported(settings);
		if (missing.length) throw new Unsupported(`Android cannot set ${missing.join(', ')}`);
		const e = this.#e;
		const s = this.state;
		// What Android says the mode is, read once and again after a change that failed: a screen set up dark
		// (screen.ts, `cmd uimode night yes`) is light where the shell may not change it, and a failed
		// change leaves it unknown; either way the next change is made, not skipped as already there.
		if (settings.colorScheme && !this.schemeRead) {
			const said = /Night mode: (yes|no)\b/.exec(await e.sh(['cmd', 'uimode', 'night']).catch(() => ''));
			if (said) s.colorScheme = said[1] === 'yes' ? 'dark' : 'light';
			// Unread (no answer, or one such as "Night mode: auto"): the change is made and read back.
			this.schemeRead = !!said;
		}
		if (settings.colorScheme && (!this.schemeRead || settings.colorScheme !== s.colorScheme)) {
			const wanted = settings.colorScheme === 'dark';
			this.schemeRead = false;
			// Android 10's shell may not change the mode (browserUi.ts `systemDarkTheme`): its switch in the
			// display settings is pressed, as a person does; elsewhere the command.
			if (apiLevel(this.#setup.target.api) === 29) {
				const at: string = await this.#d.call('url', [], { again: true });
				await systemDarkTheme(this.#d.ui, wanted);
				await this.#browserInFront(at, `the dark theme's switch was pressed for ${settings.colorScheme}`);
			} else await e.sh(['cmd', 'uimode', 'night', wanted ? 'yes' : 'no']);
			// Read back from Android: a dark scenario never runs on a light screen unnoticed.
			const night = (await e.sh(['cmd', 'uimode', 'night'])).trim();
			if (!new RegExp(`Night mode: ${wanted ? 'yes' : 'no'}\\b`).test(night))
				throw new DeviceFault(`Android did not take ${settings.colorScheme} mode: "${night}" on API ${this.#setup.target.api}`);
			console.log(`Android took ${settings.colorScheme} mode on API ${this.#setup.target.api}: "${night}"`);
			// Before the mode counts as set: after a tap that failed the next scenario sets it again.
			if (noSystemDark(this.#setup.target)) {
				await chromeTheme(this.#d.ui, wanted);
				console.log(`Chrome's own theme set ${settings.colorScheme}: on Android 9 it leaves the system's out of the page`);
			}
			s.colorScheme = settings.colorScheme;
			this.schemeRead = true;
			// The WebView app builds its activity, and so its view, again for dark mode (its manifest).
			await this.#d.tabs.followRebuiltTab('dark mode changed', this.#setup.target.browser === 'webview');
			// Firefox may keep the old mode, its own bar too (keptScheme.ts): only then it is started again.
			const missed = await schemeSeen({
				sees: () => this.#sees((a) => a.dark === wanted),
				kept: async () => this.#app?.name === 'firefox' && keptScheme(await e.sh(['dumpsys', 'activity', 'top'], 30_000).catch(() => ''), this.#d.pkg(), wanted),
				startAgain: async () => this.#d.reopen(await this.#d.call('url', [], { again: true })),
				note: (line) => {
					console.log(`::notice title=Colour scheme kept::${this.info.browser} on ${this.info.system}: ${line}`);
					this.#notes.actionNotes.push(line);
				}
			});
			if (missed) throw unseen('prefers-color-scheme', missed);
		}
		if (settings.reducedMotion !== undefined && settings.reducedMotion !== s.reducedMotion) {
			// Android's "remove animations": browsers report prefers-reduced-motion from it.
			await e.setting('global', 'animator_duration_scale', settings.reducedMotion ? 0 : 1);
			s.reducedMotion = settings.reducedMotion;
			// The WebView reads it only as it starts, unlike dark mode and the font size, which build its
			// view again: started anew on the same page, it sees it (android-32-phone-webview-1, CI run
			// 51774613083: "The page did not see the new prefers-reduced-motion", 8 scenarios).
			if (this.#setup.target.browser === 'webview') {
				const at: string = await this.#d.call('url', [], { again: true });
				console.log(`The WebView starts anew for the new animation setting, on ${new URL(at).pathname}`);
				await this.#d.reopen(at);
			}
			await this.#reaches('prefers-reduced-motion', (a) => a.reducedMotion === settings.reducedMotion);
		}
		if (settings.timeZone && settings.timeZone !== s.timeZone) {
			await setTimeZone(e, settings.timeZone);
			s.timeZone = settings.timeZone;
		}
		if (settings.textScale !== undefined && settings.textScale !== s.textScale) {
			// Unknown until it is done: after a tap that failed the next scenario sets it again.
			s.textScale = NaN;
			await this.textSize(settings.textScale);
			s.textScale = settings.textScale;
			await this.#d.tabs.followRebuiltTab('the font size changed', this.#setup.target.browser === 'webview');
		}
		// Asked of the page, not of the state kept: a browser started again opens a new tab, and Firefox's
		// switch is the tab's own, so the new one asks for the site as the browser does by default. Where no
		// page can be asked (driving 'native'), the state kept: nothing there switches it.
		if (settings.desktopSite !== undefined) {
			const now = this.#setup.driving === 'native' ? s.desktopSite : await this.#d.call('asksDesktop', [], { again: true });
			const asked = now !== settings.desktopSite;
			if (asked) await desktopSite(this.#d.ui, this.#d.channel(), settings.desktopSite);
			s.desktopSite = settings.desktopSite;
			// Opera says at once, in a dialog over the page, that it will remember the choice ("Opera ricorderà la tua scelta").
			// Only a press answered it: every page swiped before one had no view (CI run 53017330283, android-30-phone-opera-2).
			if (asked && this.#app?.name === 'opera') for (const answer of await this.#d.dialogs.answer()) this.#notes.actionNotes.push(answer.said);
		}
	};

	/**
	 * Text size, as each browser takes it:
	 * - Chrome and the WebView scale text by the system font size (their own text scaling follows it
	 *   unless changed in their settings, which provisioning never does): the system's `font_scale` is
	 *   their text size.
	 * - Opera's own buttons and sheets follow it, its pages do not (suite/areas/text.ts `OPERA_KEEPS`).
	 * - Firefox follows it while "Automatic font sizing" is on (its default), checked once in its
	 *   accessibility settings and turned on if off.
	 * - Chrome 138 leaves it out of a page that sets `text-size-adjust`, and does not know the page's
	 *   `text-scale` yet: its readers enlarge the page with Chrome's own zoom, and so does this.
	 */
	async textSize(scale: number): Promise<void> {
		// A size the image refuses is not asked for: the scenario that needs it is skipped, saying why.
		const max = androidTextMax(this.#setup.target);
		if (max !== undefined && scale > max + 1e-9)
			throw new Unsupported(`Android ${this.#setup.target.api === '30' ? '11' : this.#setup.target.api}'s Play Store image takes text up to ${Math.round(max * 100)}%, not ${Math.round(scale * 100)}%`);
		if (chrome138(this.#setup.target)) {
			const zoom = chromeZoomFor(scale / this.#setup.screen.text);
			await chromeZoom(this.#d.ui, zoom);
			console.log(`Chrome's own zoom at ${zoom}%: this one leaves the system's text size out of the page`);
			return;
		}
		await this.#e.setting('system', 'font_scale', scale);
		await this.#d.sleep(1000);
		const app = this.#app?.name;
		if (app === 'firefox' && !this.#automaticFonts) {
			await firefoxAutomaticFonts(this.#d.ui);
			this.#automaticFonts = true;
		}
	}

	/** Waits until the page sees a system setting (the browser passes it on a moment later). */
	async #reaches(what: string, test: (appearance: Appearance) => boolean, when = '') {
		const missed = await this.#sees(test);
		if (missed) throw unseen(when ? `${what} ${when}` : what, missed);
	}

	/** Nothing once the page sees what `test` asks, within 10 s; else what it saw last. A page that fails to answer throws. */
	async #sees(test: (appearance: Appearance) => boolean): Promise<Appearance | undefined> {
		const end = Date.now() + 10_000;
		for (;;) {
			const seen = await this.#d.call('appearance', [], { again: true, timeout: 10_000 });
			if (test(seen)) return undefined;
			if (Date.now() > end) return seen;
			await this.#d.sleep(500);
		}
	}

	/**
	 * The browser in front again after another app's screen (Android's settings): what is resumed is read;
	 * if it is not the browser, the browser's own start brings it back on `at`, which is said; still not
	 * in front, a fault of the device.
	 */
	async #browserInFront(at: string, after: string): Promise<void> {
		const resumed = async () => resumedPackage(await this.#e.sh(['dumpsys', 'activity', 'activities'], 30_000).catch(() => ''));
		const front = await resumed();
		if (front === this.#d.pkg() || front === null) return;
		console.log(`${front} was in front after ${after}: ${this.info.browser} brought back with its own start, on ${new URL(at).pathname}`);
		await this.#e.sh(this.#d.intent(at, false), 30_000);
		await this.#d.sleep(1500);
		const again = await resumed();
		if (again !== this.#d.pkg() && again !== null) throw new DeviceFault(`${this.info.browser} is not in front after ${after}: ${again} is`);
	}
}
