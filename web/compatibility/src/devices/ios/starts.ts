// The browser started again: with its tabs forgotten, after a dead one with the simulator rebooted, and Firefox's first
// page; and what a launch proves once it runs.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { wait as delay } from './timing.ts';
import { keepsKeyboardMark } from '../../config/ios.ts';
import { checkpoint } from '../../core/lease.ts';
import { messageOf } from '../../errors.ts';
import { Abandoned, DeviceDied } from '../device.ts';
import type { View } from './view.ts';
import { show } from './session.ts';
import { prepareBars } from './bars.ts';
import { launchArguments, openUrl } from './capabilities.ts';
import { filmStop } from './film.ts';
import { NotListed, openFirstPage, withoutHash } from './firefoxOpen.ts';
import { openWithoutMark } from './keyboard.ts';
import { wdaProcesses } from './touchBound.ts';
import { within } from '../../time.ts';
import { cameraDenied, cameraIsDenied, clearFirefoxTabs, clearSafariTabs, collectCrashes, reboot } from './provision.ts';
import { run, xcrun } from './shell.ts';
import * as ui from './ui.ts';
import { LISTED_WITHIN, SAFARI, longHistory, parseVersion, safariStarts, startUntilListed } from './versions.ts';

/** At launch: the configuration's bar position exists here and took effect. */
export async function prepare(d: View) {
	const { core } = d;
	if (core.target.browser === 'safari') await d.inSight();
	if (core.target.browser === 'safari' && !(await cameraIsDenied(core.sim.udid))) {
		// Its database exists now that Safari loaded the blank page; written with Safari stopped.
		await d.sim().terminateApp(SAFARI);
		await cameraDenied(core.sim.udid, true);
		await d.reopenNow(core.blank);
	}
	await prepareBars(d);
}

/**
 * A dead browser comes back on the blank page: the evidence of its death is kept, the simulator is
 * rebooted (its graphics may have gone with the browser) and configured again as provisioning left
 * it, and a new session starts.
 */
export function restart(d: View) {
	return d.guard('restart', async () => {
		const { core } = d;
		// Nothing before the reboot waits on a simulator that stands still: each step has a time of its
		// own, and what it took is said (a restart after a touch that hung took longer than 1200 s,
		// ios-27.2-phone-2-part3 in CI run 51976516744).
		const took: string[] = [];
		const step = async (what: string, ms: number, work: () => Promise<unknown>) => {
			const begun = Date.now();
			await within(work, ms, what).catch((error: Error) => {
				if (error instanceof Abandoned) throw error;
				took.push(`${what} given up (${messageOf(error)})`);
			});
			took.push(`${what} ${((Date.now() - begun) / 1000).toFixed(1)} s`);
		};
		await step('crash evidence', 150_000, () => collectCrashes(core.sim.udid, join(core.results, `restart-${++core.restarts}`), core.since));
		core.since = new Date();
		await step('film', 90_000, () => filmStop(d));
		await step('session', 15_000, () => d.driver.deleteSession());
		checkpoint();
		// A server whose old session still holds it refuses the next ("Maximum occupation time is
		// exceeded in queue 1", CI run 51154186076, after a map page hung WebDriverAgent on iOS 18.6):
		// the next session starts on a server of its own.
		await core.appium.stop();
		// Its WebDriverAgent outlives it, still in the touch it was given: ended, not waited for.
		const wda = wdaProcesses(await run('ps', ['-axo', 'pid=,command=']).catch(() => ''), core.sim.udid);
		for (const pid of wda) {
			try {
				process.kill(pid, 'SIGKILL');
			} catch {
				// Ended meanwhile.
			}
		}
		took.push(wda.length ? `WebDriverAgent ended (${wda.length} processes)` : 'no WebDriverAgent left');
		console.log(`Restart: ${took.join(', ')}`);
		core.installed = undefined;
		core.scale = undefined;
		core.keyboardSeen = false;
		await reboot(core.sim.udid, core.configured);
		if (core.target.browser === 'firefox') await clearFirefoxTabs(core.sim.udid);
		// What a reboot keeps (Safari's per-site settings, accessibility defaults, the windowing
		// settings of iPadOS 26 and of Stage Manager) stays known, so that `reset` puts it back; the rest is the configuration's.
		const before = core.state;
		core.state = {
			...core.baseline(),
			reducedMotion: before.reducedMotion,
			zoom: before.zoom,
			desktopSite: before.desktopSite,
			window: parseVersion(core.sim.version).major >= 26 || before.window === 'stage-manager' ? before.window : 'full'
		};
		await core.session();
		// It boots upright. `reset` puts the window back before it turns the device, and took the picture of an
		// upright iPad for one on its side: "1032x1376 on a 1376x1032 screen: not full", and every scenario
		// after it was not run (iPadOS 26.5, 26 Dec 2026).
		core.state.orientation = await d.readOrientation();
		await show(core, d.sim());
		if (core.target.browser === 'firefox') await d.openFirefox();
		await d.reset();
		await d.prepare();
	});
}

/** The blank page a scenario starts from, in Safari started afresh where its history has grown long. */
export async function openBlank(d: View): Promise<void> {
	const { blank, bundle, keyboardSeen, target } = d.core;
	// A keyboard seen on 26.0 restarts it anyway, and counts as such.
	if (keepsKeyboardMark(target) && keyboardSeen && d.app === bundle) return openWithoutMark(d, blank);
	const most = longHistory(target);
	const entries = most === Infinity ? 0 : await d.script<number>('return history.length', true).catch((error: unknown) => {
		if (error instanceof Abandoned || error instanceof DeviceDied) throw error;
		return 0;
	});
	if (entries >= most) {
		console.log(`Safari was started afresh: ${entries} entries in its history slow every opening`);
		return d.reopenNow(blank);
	}
	if (keepsKeyboardMark(target)) return openWithoutMark(d, blank);
	return d.open(blank);
}

/** The browser ended and started fresh at the address: Safari and Firefox with no tab restored. */
export async function reopenNow(d: View, url: string) {
	const { core } = d;
	const bundle = core.bundle;
	const end = async () => {
		await d.sim().terminateApp(bundle).catch(() => {});
		await delay(1500);
		core.context = undefined;
		core.expected = url;
		core.mappings.clear();
		core.keyboardSeen = false;
		core.windowsRead = false;
	};
	if (core.target.browser === 'safari') {
		const starts = await startUntilListed(
			safariStarts(core.sim.version),
			async (n) => {
				await end();
				// Started again, it brings back the one tab the first start opened (versions.ts `safariStarts`).
				if (n > 1) {
					await d.sim().launchApp(bundle);
					return;
				}
				await clearSafariTabs(core.sim.udid);
				await d.sim().openUrl(url);
			},
			() => d.listed(LISTED_WITHIN)
		);
		if (starts > 1) console.log(`Safari listed no page in the web inspector for ${LISTED_WITHIN / 1000} s after it was started: started again (start ${starts})`);
	} else {
		await end();
		if (core.target.browser === 'firefox') await clearFirefoxTabs(core.sim.udid);
		// The apps start again with their launch arguments; Firefox then opens the address. A time zone
		// set (the Mac's own, settings.ts `hostZone`) is given in their own environment too: one set in
		// the simulator alone left the page of an app started by XCTest in UTC (CI run 51320866412,
		// WKWebView on iOS 15.5).
		const environment = core.state.timeZone ? { TZ: core.state.timeZone } : undefined;
		await d.driver.execute('mobile: launchApp', { bundleId: bundle, arguments: launchArguments(core.target, url), ...(environment && { environment }) });
		if (core.target.browser === 'firefox') await d.sim().openUrl(openUrl(core.target, url));
	}
	await d.toWeb();
	await d.ready();
}

/**
 * Firefox's first page, the blank one: waited for, and asked for again where Firefox does not open it
 * (firefoxOpen.ts). Its address must be the one asked for. Evidence: the whole screen, SpringBoard's and
 * Firefox's trees, and at the end the simulator's log.
 */
export async function openFirefox(d: View) {
	const { core } = d;
	core.expected = core.blank;
	let kept = 0;
	await openFirstPage({
		look: async (ms) => {
			try {
				await d.toWeb(ms, true);
			} catch (error) {
				if (error instanceof NotListed) return false;
				throw error;
			}
			const at = (await d.contexts()).find((c) => c.id === core.context)?.url;
			if (at && withoutHash(at) === withoutHash(core.blank)) return true;
			core.context = undefined;
			throw Error(`Firefox's page is at ${at ?? 'no address'}, not at ${core.blank}`);
		},
		askAgain: () => ui.firefoxAskAgain(d.native, core.blank),
		promptShown: () => ui.openInShown(d.native),
		acceptPrompt: () => ui.acceptOpenIn(d.native),
		keep: async (label) => {
			const n = ++kept;
			const base = join(core.results, `firefox-open-${n}-${label}`);
			const lines: string[] = [];
			await xcrun(['simctl', 'io', core.sim.udid, 'screenshot', '--type=png', `${base}-screen.png`], { timeout: 60000 })
				.then(() => lines.push(`${base}-screen.png`))
				.catch((e: unknown) => lines.push(`no picture (${messageOf(e)})`));
			for (const app of ['com.apple.springboard', 'auto'] as const) {
				const file = `${base}-${app === 'auto' ? 'firefox' : 'springboard'}.xml`;
				await d.native.native();
				await core.browser
					.updateSettings({ defaultActiveApplication: app })
					.then(() => core.browser.getPageSource())
					.then((xml) => writeFile(file, xml))
					.then(() => lines.push(file))
					.catch((e: unknown) => lines.push(`no tree of ${app} (${messageOf(e)})`));
			}
			if (label === 'end') lines.push(await d.inspectorEvidence().catch((e: unknown) => `no simulator log (${messageOf(e)})`));
			return `kept: ${lines.join(', ')}`;
		},
		now: () => Date.now(),
		sleep: (ms) => delay(ms),
		log: (line) => console.log(line)
	});
}
