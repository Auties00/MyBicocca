// What the files of this folder need of a device: one view of the session, under its lease (device.ts `IosDevice`).
import type { ScenarioEvent } from '../../contracts/outcome.ts';
import type { Band, Rect, Viewport } from '../../page/contract.ts';
import type { PageApi } from '../../page/index.ts';
import type { CallOptions, DeviceInfo, Point } from '../device.ts';
import type { Markers } from '../picture/markers.ts';
import type { Frame } from './frame.ts';
import type { Box, Mapping } from './geometry.ts';
import type { Token } from './lease.ts';
import type { Core } from './session.ts';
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
}
