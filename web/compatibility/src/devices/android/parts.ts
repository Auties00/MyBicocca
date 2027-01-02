// What every part of the Android device (device.ts) is made with: what the device was started with, and what it has to
// say of its own.
import type { ChildProcess } from 'node:child_process';
import type { Screen } from '../../config/schema.ts';
import type { ScenarioEvent } from '../../contracts/outcome.ts';
import type { Site } from '../../site/contract.ts';
import type { DeviceInfo, WindowMode } from '../device.ts';
import type { Emulator } from './adb.ts';
import type { AndroidTarget, BrowserApp, Driving } from './browsers.ts';
import type { Physical } from './screen.ts';

/** What the device was started with: the matrix's target, one screen configuration, the site. */
export interface AndroidSetup {
	target: AndroidTarget;
	screen: Screen;
	site: Site;
	emulator: Emulator;
	driving: Driving;
	/** Natural display size, before `wm size`. */
	physical: Physical;
	info: DeviceInfo;
	modes: readonly WindowMode[];
	/** The Appium server this process started, if it had to. */
	appium?: ChildProcess;
	/** Where crash and process logs go when the browser fails or dies (the configuration's results). */
	results?: string;
	/** Where pinned drivers are kept between runs (MYBICOCCA_CACHE). */
	cache: string;
}

/** What the device says of its own, for the log's reader and the report. */
export class Notes {
	/** What the last start needed besides opening the address, for the report (`startNotes`). */
	startNotes: string[] = [];
	/** What the last reset found (Device.resetNotes). */
	resetNotes: string[] = [];
	/** What the device did of its own during the scenario (Device.actionNotes). */
	actionNotes: string[] = [];
	/** Of these, what the report counts (Device.events). */
	happened: ScenarioEvent[] = [];
}

/** What each part has at hand. */
export interface Common {
	readonly setup: AndroidSetup;
	/** The emulator, each of its commands checking the scenario's lease before and after. */
	readonly e: Emulator;
	readonly app: BrowserApp | undefined;
	readonly info: DeviceInfo;
	readonly notes: Notes;
}
