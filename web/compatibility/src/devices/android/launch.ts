// Starts the target's browser on the emulator in one screen configuration, on the blank page: once
// per configuration, each in its own process (src/cli/screen.ts).
import type { Screen } from '../../config/schema.ts';
import type { Site } from '../../site/contract.ts';
import type { Device, DeviceInfo, WindowMode } from '../device.ts';
import { Emulator } from './adb.ts';
import { WEBVIEW_PACKAGE, appOf, driving, type AndroidTarget } from './browsers.ts';
import { AndroidDevice } from './device.ts';
import { ensureAppium, stopAppium } from './drivers.ts';
import { messageOf } from '../../errors.ts';
import { installedVersion } from './provision.ts';
import { describeScreen, deviceName, physicalSize, prepare, screenOn } from './screen.ts';
import { shellCommands } from './ui.ts';

export interface LaunchOptions {
	site: Site;
	/** Where crash and process logs go when the browser fails or dies: the configuration's results. */
	results: string;
	/** Where pinned drivers are kept between runs (MYBICOCCA_CACHE). */
	cache: string;
	/** The emulator; the attached one when none is given. */
	emulator?: Emulator;
}

/** The window modes this emulator offers, found on the device rather than assumed per API level. */
async function windowModes(emulator: Emulator, target: AndroidTarget): Promise<WindowMode[]> {
	if (target.family === 'phone') return ['full'];
	const modes: WindowMode[] = ['full'];
	const api = await emulator.api();
	const help = shellCommands(
		await emulator.sh(['dumpsys', 'activity', 'service', 'SystemUIService', 'WMShell', 'help']).catch(() => '')
	);
	if (api >= 33 && help.has('splitscreen')) modes.push('split-half');
	if (api >= 30 && (await emulator.getSetting('global', 'enable_freeform_support')) === '1') modes.push('freeform');
	if (help.has('desktopmode')) modes.push('desktop-windowing');
	return modes;
}

/**
 * Starts the target's browser on the emulator in one screen configuration, on the blank page. The
 * site must serve the probe (`probe: true`) for browsers that use it: Firefox until MYBICOCCA_DRIVERS
 * names it. The device returned holds everything the start made; a start that fails ends it all itself.
 */
export async function launch(target: AndroidTarget, screen: Screen, { site, results, cache, emulator: given }: LaunchOptions): Promise<Device> {
	const emulator = given ?? (await Emulator.connect());
	await using started = new AsyncDisposableStack();
	const appium = await ensureAppium();
	started.defer(() => stopAppium(appium));
	const physical = physicalSize(await emulator.sh(['wm', 'size']));
	await prepare({ emulator, screen, site, target, physical });
	const app = appOf(target);
	const pkg = app?.package ?? WEBVIEW_PACKAGE;
	const api = await emulator.api();
	const release = (await emulator.sh(['getprop', 'ro.build.version.release'])).trim();
	const info: DeviceInfo = {
		platform: 'android',
		browser: target.browser,
		browserVersion: (await installedVersion(emulator, pkg)) ?? 'unknown',
		system: `Android ${release} (API ${api})`,
		device: deviceName(target.device),
		screen: describeScreen(screenOn(screen, api), physical),
		touch: true
	};
	const device = new AndroidDevice({
		target,
		screen,
		site,
		emulator,
		driving: driving(target),
		physical,
		info,
		modes: await windowModes(emulator, target),
		appium,
		results,
		cache
	});
	started.defer(() => device.close().catch((error: unknown) => console.warn(`What a failed start left could not be closed: ${messageOf(error)}`)));
	await device.boot();
	const agent = await device.userAgent();
	const engine = agent?.match(/Chrome\/(\d+)/)?.[1];
	if (engine && app?.name !== 'chrome') info.basedOn = `Chromium ${engine}`;
	if (target.browser === 'customtabs' && app) info.basedOn = `${app.label} ${info.browserVersion}`;
	// The device's own from here on, until its `close`.
	started.move();
	return device;
}
