// Starts the target's browser on the emulator in one screen configuration, on the blank page: once
// per configuration, each in its own process (src/cli/screen.ts).
import type { Screen } from '../../config/schema.ts';
import { messageOf } from '../../errors.ts';
import { freePort } from '../../net.ts';
import type { Site } from '../../site/contract.ts';
import type { Device, DeviceInfo, WindowMode } from '../device.ts';
import { Emulator } from './adb.ts';
import { WEBVIEW_PACKAGE, appOf, driving, type AndroidTarget } from './browsers.ts';
import { AndroidDevice } from './device.ts';
import { ensureAppium, stopAppium } from './drivers.ts';
import { installedVersion } from './provision.ts';
import { describeScreen, deviceName, physicalSize, prepare } from './screen.ts';
import { shellCommands } from './ui.ts';

export interface LaunchOptions {
	site: Site;
	/** Where crash and process logs go when the browser fails or dies: the configuration's results. */
	results: string;
	/** Where pinned drivers are kept between runs (MYBICOCCA_CACHE). */
	cache: string;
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
 * site must serve the probe (`probe: true`) for browsers that use it: Firefox and Samsung Internet
 * until MYBICOCCA_DRIVERS names them.
 */
export async function launch(target: AndroidTarget, screen: Screen, { site, results, cache }: LaunchOptions): Promise<Device> {
	const emulator = await Emulator.connect();
	const appium = await ensureAppium();
	try {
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
			screen: describeScreen(screen, physical),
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
		await device.boot();
		const agent = (await device.userAgent()) ?? (app?.socket ? await devtoolsAgent(emulator, app.socket) : undefined);
		const engine = agent?.match(/Chrome\/(\d+)/)?.[1];
		if (engine && app?.name !== 'chrome') info.basedOn = `Chromium ${engine}`;
		if (target.browser === 'customtabs' && app) info.basedOn = `${app.label} ${info.browserVersion}`;
		return device;
	} catch (error) {
		await stopAppium(appium);
		throw error;
	}
}

/**
 * The user agent a Chromium browser reports on its DevTools socket (`/json/version`), for browsers
 * driven through the probe (Samsung Internet): read only, the page is not driven through it.
 */
async function devtoolsAgent(emulator: Emulator, socket: string): Promise<string | undefined> {
	const port = await freePort();
	try {
		await emulator.forward(port, socket);
		const response = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(10_000) });
		const version = (await response.json()) as Record<string, string>;
		return version['User-Agent'];
	} catch (error) {
		console.warn(`No user agent on ${socket}: ${messageOf(error)}`);
		return undefined;
	} finally {
		await emulator.unforward(port);
	}
}
