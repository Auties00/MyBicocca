// What the files of this folder need of a device: one view of the session, under its lease (device.ts `IosDevice`).
import type { ScenarioEvent } from '../../contracts/outcome.ts';
import type { Band, Rect, Viewport } from '../../page/contract.ts';
import type { PageApi } from '../../page/index.ts';
import type { CallOptions, Device, DeviceInfo, Point } from '../device.ts';
import type { Markers } from '../picture/markers.ts';
import type { Frame } from './frame.ts';
import type { Box, Mapping } from './geometry.ts';
import type { Token } from './lease.ts';
import type { WebContext } from './popups.ts';
import type { Doc, Sees } from './scripts.ts';
import type { Chooser, Core } from './session.ts';
import type { simctl } from './shell.ts';
import type { Native } from './ui.ts';

export interface View {
	readonly core: Core;
	readonly info: DeviceInfo;
	readonly token: Token;
	/** The driver as this view's lease sees it. */
	readonly driver: WebdriverIO.Browser;
	readonly native: Native;
	/** What the device did of its own during the scenario, for its report (Device.actionNotes). */
	readonly acted: string[];
	/** Of these, what the report counts (Device.events). */
	readonly happened: ScenarioEvent[];
	call<K extends keyof PageApi>(name: K, args: Parameters<PageApi[K]>, options?: CallOptions): Promise<Awaited<ReturnType<PageApi[K]>>>;
	script<T>(source: string, rerun: boolean, ...args: unknown[]): Promise<T>;
	viewport(): Promise<Viewport>;
	/** A screenshot, upright. */
	frame(): Promise<Frame>;
	/** The screen in points, the bars over the page and the web views, from the accessibility tree. */
	screenPoints(): Promise<{ frame: Frame; screen: { width: number; height: number }; bars: { top: number; bottom: number }; controls: string[]; webView: Box | undefined }>;
	mapping(viewport: Viewport): Promise<Mapping | undefined>;
	mappingKey(viewport: Viewport): string;
	/** Finds the control, paints its markers and finds them on the screen. The markers decide. */
	mark(what: { css: string; text?: string }): Promise<{ at: Point; scale: number; reach: number }>;
	look(before: { rect: Rect; viewport: Viewport }, map: Mapping | undefined, band?: Band): Promise<{ result: Markers; scale: number; across: number }>;
	bandOnScreen(): Promise<Band | undefined>;
	bandAboveFormBar(): Promise<Band | undefined>;
	keyboardShown(): Promise<boolean>;
	hideKeyboard(): Promise<void>;
	/** Declines the windows of the browser's own over the page; says which. */
	answer(): Promise<string[]>;
	/** The tab the page opened, where this is one (windows.ts). */
	tab?: string | undefined;
	/** Whether this is the tab the page opened, read from the page that opened it. */
	readonly through: boolean;
	readonly losesTabs: boolean;
	/** Checks the lease; errors that say the browser or driver is gone become DeviceDied. */
	guard<T>(what: string, work: () => Promise<T>): Promise<T>;
	/** The web views there now: what a tab opened by the next action is told apart from. */
	snapshot(): Promise<void>;
	/** Whether the driver sees a keyboard. */
	driverSeesKeys(): Promise<boolean>;
	/** The word of the page in Safari's in-app sheet on it. */
	pageHasKeys(): Promise<boolean>;
	keyboardMinimized(): Promise<boolean>;
	/** Brings the minimized keyboard back; what was done, step by step. */
	raiseKeys(steps?: string[]): Promise<string | undefined>;
	/** The minimized keyboard's own button. */
	barsKeyboard(): Promise<{ id: string; label: string } | undefined>;
	/** What shows where the keyboard should be, kept; where. */
	keyboardEvidence(css: string): Promise<string>;
	/** What the system says has the keyboard's focus, in words. */
	focus(): Promise<string>;
	press(what: { css: string; text?: string }): Promise<void>;
	navigate(what: string, act: () => Promise<void>, to?: string): Promise<void>;
	/** The browser ended and started fresh at the address: Safari and Firefox with no tab restored. */
	reopenNow(url: string): Promise<void>;
	toNative(): Promise<void>;
	/** simctl for this simulator, after the lease is checked. */
	sim(): ReturnType<typeof simctl>;
	/** The app whose death is DeviceDied: the browser; undefined for an installed web app. */
	readonly app?: string | undefined;
	/** What of Safari's or the system's own covers the page. */
	covers(): Promise<string[]>;
	contexts(): Promise<WebContext[]>;
	toWeb(timeout?: number, quiet?: boolean): Promise<void>;
	doc(): Promise<Doc>;
	ready(timeout?: number): Promise<void>;
	open(url: string): Promise<void>;
	sees(): Promise<Sees>;
	readonly orientation: NonNullable<Device['orientation']>;
	turn(to: 'portrait' | 'landscape'): Promise<void>;
	/** A device for another web view of the same session, under this view's lease. */
	sibling(info: DeviceInfo, chooser: Chooser, app: string | undefined, onClose: () => Promise<void>): Device & View;
	/** A device for the tab the page opened, read from the page that opened it. */
	throughOpener(onClose: () => Promise<void>): Device & View;
	/** Which web view this view drives. */
	readonly chooser: Chooser;
	/** Since when its tab is missing from the web inspector's list (popups.ts `tabMissing`). */
	tabGoneSince?: number | undefined;
	keepPage(context: string, timeout: number): Promise<void>;
	/** What the web inspector and the screen showed while no page came, kept; where. */
	inspectorEvidence(): Promise<string>;
	/** The simulator's pixels per point. */
	pixelScale(): Promise<number>;
	/** Runs in the web context; work that only reads (`rerun`) is run again where its page went away. */
	inWeb<T>(work: () => Promise<T>, rerun: boolean): Promise<T>;
	/** The document whose screen stayed one colour through a whole wait before the placing marks (pagePlace). */
	stayedBlank?: string | undefined;
	reset(): Promise<void>;
	/** Firefox's first page, the blank one. */
	openFirefox(): Promise<void>;
	prepare(): Promise<void>;
	readOrientation(): Promise<'portrait' | 'landscape'>;
	/** Whether the web inspector lists a page of this view's within so long. */
	listed(timeout: number): Promise<boolean>;
	/** At launch: the page is what the screen shows. */
	inSight(): Promise<void>;
}
