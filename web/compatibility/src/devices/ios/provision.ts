// Readies the hosted Mac for one iOS target, once per job:
// Appium and its driver, the Xcode and runtime the version needs, WDA built once, the browser or test
// app, and one fresh simulator, booted and configured. `configure` is run again after every reboot
// (Device.restart), so the simulator is always in the state provisioning left it in.
//
// Popups are prevented here, not answered: the password sheets and the keyboard's introduction by
// simulator defaults, the camera in Safari's PerSitePreferences.db, location through `simctl privacy`,
// Firefox's offer to save logins in its own defaults. The browser's bar position is written to the
// plist it reads at launch; the device proves it took effect.
//
// The builds (WDA, Firefox, the test apps) run one after the other: the hosted Mac has 3 cores.
import { existsSync, mkdirSync } from 'node:fs';
import { copyFile, cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Env } from '../../config/env.ts';
import { IOS_DRAWS_MAP } from '../../config/ios.ts';
import type { Screen } from '../../config/schema.ts';
import { messageOf } from '../../errors.ts';
import type { SiteOptions } from '../../site/contract.ts';
import { steadily } from '../../setup/steadily.ts';
import { Abandoned } from '../device.ts';
import { bundleOf } from './capabilities.ts';
import { guarded, type Token } from './lease.ts';
import { answered, beforeBrowser, run, simctl, until, xcrun } from './shell.ts';
import { beforeBoot, heavy, settle, switchOff, writeLoadOff } from './loadOff.ts';
import {
	APPS,
	CAMERA_DENIED_SQL,
	CAMERA_READ_SQL,
	CAMERA_SCHEMA_SQL,
	SITE_TABLES_SQL,
	forgetSitesSql,
	FENNEC,
	FIREFOX_GROUP,
	FIREFOX_PREVENT,
	PACKAGE_MAX_XCODE,
	PINS,
	PREVENT,
	SAFARI,
	SAFARI_IPAD_PREVENT,
	barsPlan,
	cameraSchemaOk,
	defaultsEqual,
	defaultsArgs,
	firstLife,
	isTablet,
	runtimeId,
	runtimeSource,
	screenCommands,
	type IosTarget
} from './versions.ts';

/** What the screen processes need from provisioning, passed to them in the environment. */
export interface Provisioned {
	udid: string;
	/** The runtime's own version (`18.5`, `26.0.1`). */
	version: string;
	/** WDA's derived data, built for testing. */
	wda: string;
}

export const ENV = {
	udid: 'MYBICOCCA_IOS_UDID',
	version: 'MYBICOCCA_IOS_VERSION',
	wda: 'MYBICOCCA_IOS_WDA',
	/** A Fennec.app built by firefox.sh elsewhere (a job of its own), used instead of building here. */
	firefox: 'MYBICOCCA_FIREFOX_APP'
} as const;

export function environment(p: Provisioned): Record<string, string> {
	return { [ENV.udid]: p.udid, [ENV.version]: p.version, [ENV.wda]: p.wda };
}

export function provisioned(env: NodeJS.ProcessEnv = process.env): Provisioned {
	const udid = env[ENV.udid];
	const version = env[ENV.version];
	const wda = env[ENV.wda];
	if (!udid || !version || !wda) throw Error(`The iOS simulator is provisioned by src/cli/run.ts, which sets ${ENV.udid}, ${ENV.version} and ${ENV.wda}`);
	return { udid, version, wda };
}

/**
 * Where provisioning builds and downloads (WDA, the test apps, a runtime package): the job's temporary
 * folder, or a slot's own folder in it when runs share the Mac (config/env.ts MYBICOCCA_IOS_SLOT).
 */
export function tempFolder(env: NodeJS.ProcessEnv = process.env): string {
	const base = env.RUNNER_TEMP ?? tmpdir();
	const slot = Env.parse(env).MYBICOCCA_IOS_SLOT;
	return slot === undefined ? base : join(base, `slot-${slot}`);
}

const temp = () => {
	const folder = tempFolder();
	mkdirSync(folder, { recursive: true });
	return folder;
};

/**
 * simctl and host commands for a device's lease: with a token, each command checks it first, so an
 * abandoned scenario stops before its next command (lease.ts). Provisioning itself has none.
 */
function sim(udid: string, token?: Token) {
	return token ? guarded(() => simctl(udid), token) : simctl(udid);
}
function host<T>(token: Token | undefined, what: string, command: () => Promise<T>): Promise<T> {
	token?.check(what);
	return command();
}
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const appiumHome = () => process.env.APPIUM_HOME ?? join(homedir(), '.appium');

/** The site's options for every iOS target: no WebGL, so the map shows its fallback (config/ios.ts IOS_DRAWS_MAP). */
export function siteOptions(_target: IosTarget): Pick<SiteOptions, 'noWebGL'> {
	return { noWebGL: !IOS_DRAWS_MAP };
}

/**
 * Every iOS version builds WDA and runs with the image's default Xcode: macos-26 ships only Xcode 26.x
 * (actions/runner-images' macos-26-arm64 Readme), which installs Apple's runtimes back to 15.2 (their
 * index's maxXcodeVersion 26.99.0). iOS 16.4 is not tested: Xcode 26.6 never resumes WDA's test
 * runner on its runtime (config/ios.ts, IOS_LEFT_OUT). A WDA that does not attach fails the session
 * loudly.
 */
export const provision = (target: IosTarget): Promise<Provisioned> => beforeBrowser(() => provisionOnce(target));

async function provisionOnce(target: IosTarget): Promise<Provisioned> {
	console.log(await run('xcodebuild', ['-version']));
	// The Mac's own search index takes one of its 3 cores for the first minutes, just as the simulator boots.
	if (process.env.CI === 'true') await run('sudo', ['mdutil', '-a', '-i', 'off']).catch((error: unknown) => console.log(`The search index stays on: ${messageOf(error)}`));
	await installAppium();
	await ensureRuntime(target.version);
	const wda = await buildWda();
	const app = await browserApp(target);
	const udid = await createSimulator(target);
	await boot(udid, target);
	if (app) await simctl(udid).installApp(app);
	if (target.browser === 'wkwebview' || target.browser === 'sfsafariviewcontroller') await startsOnce(udid, target, APPS[target.browser]);
	const version = await runtimeVersion(target.version);
	await configure(udid, target);
	return { udid, version, wda };
}

/** Crash reports of the test apps, named after their executables (apps/build.sh). */
const TEST_APP_REPORT = new RegExp(`^(${Object.values(APPS)
	.map((a) => a.name)
	.join('|')})-`);

/**
 * A test app that cannot start fails the session only after XCUITest's four minutes of tries, as
 * "Cannot launch ci.compat.wkwebview application" (CI: WKWebView on iOS 15.5 and on 27.2, in every
 * run so far). Started once here with simctl: an app that simctl cannot start (27.2: "did not return
 * a process handle", the process gone before the launch returned) or that is gone a few seconds later
 * fails provisioning with what its crash report says, and the report is kept in the results.
 */
async function startsOnce(udid: string, target: IosTarget, app: { bundle: string; name: string }) {
	const s = simctl(udid);
	const since = Date.now() - 1000;
	let rejected = '';
	try {
		await s.launchApp(app.bundle, 1);
		await new Promise((resolve) => setTimeout(resolve, 5000));
		const listed = (await s.spawnProcess(['launchctl', 'list'])).stdout;
		const line = listed.split('\n').find((l) => l.includes(`UIKitApplication:${app.bundle}[`));
		const pid = line?.trim().split(/\s+/)[0];
		if (pid && /^\d+$/.test(pid)) {
			await s.terminateApp(app.bundle).catch(() => {});
			return;
		}
		rejected = `gone 5 s after it started (launchctl: ${line?.trim() ?? 'not listed'})`;
	} catch (error) {
		rejected = `refused by simctl launch: ${messageOf(error).split('\n').filter(Boolean).slice(0, 4).join(' ')}`;
	}
	// The report is written a moment after the process ends.
	const reports = join(homedir(), 'Library/Logs/DiagnosticReports');
	const kept = join(resolve(process.env.MYBICOCCA_RESULTS ?? 'results'), target.id, 'provisioning');
	const found: string[] = [];
	const end = Date.now() + 20000;
	while (!found.length && Date.now() < end) {
		await new Promise((resolve) => setTimeout(resolve, 1000));
		for (const name of await readdir(reports).catch(() => [] as string[])) {
			if (!TEST_APP_REPORT.test(name)) continue;
			const info = await stat(join(reports, name)).catch(() => undefined);
			if (info?.isFile() && info.mtime.getTime() >= since) found.push(name);
		}
	}
	const reasons: string[] = [];
	for (const name of found) {
		await mkdir(kept, { recursive: true });
		await copyFile(join(reports, name), join(kept, name)).catch(() => {});
		reasons.push(`${name}: ${crashSummary(await readFile(join(reports, name), 'utf8'))}`);
	}
	throw Error(
		`${app.name} (${app.bundle}) does not start: ${rejected}; ${reasons.length ? `${reasons.join(' | ')} (kept in ${kept})` : `no crash report in ${reports} within 20 s`}`
	);
}

/** One frame of a crash report's thread: its image and symbol. */
interface Frame {
	imageIndex?: number;
	symbol?: string;
	imageOffset?: number;
}

/**
 * What a crash report (.ips: a JSON header line, then the JSON body) says of why the process ended:
 * exception, termination (dyld's "Library missing" and its message among the reasons), the
 * application-specific information (Swift's fatal error), and the faulting thread's first frames.
 * The raw start of the report when it is not that JSON.
 */
export function crashSummary(text: string): string {
	const body = text.slice(text.indexOf('\n') + 1);
	try {
		const report = JSON.parse(body) as {
			exception?: unknown;
			termination?: unknown;
			asi?: unknown;
			faultingThread?: number;
			threads?: { frames?: Frame[] }[];
			usedImages?: { name?: string }[];
		};
		const frames = (report.threads?.[report.faultingThread ?? 0]?.frames ?? [])
			.slice(0, 8)
			.map((f) => `${report.usedImages?.[f.imageIndex ?? -1]?.name ?? '?'} ${f.symbol ?? `+${f.imageOffset ?? '?'}`}`);
		return JSON.stringify({ exception: report.exception, termination: report.termination, asi: report.asi, frames }).slice(0, 4000);
	} catch {
		return text.slice(0, 3000).replace(/\s+/g, ' ');
	}
}

/** Appium and the XCUITest driver at their pins. */
async function installAppium() {
	const version = (await run('appium', ['--version']).catch(() => '')).trim();
	if (version !== PINS.appium) await steadily('npm', ['install', '-g', `appium@${PINS.appium}`]);
	const listed = await run('appium', ['driver', 'list', '--installed', '--json']).catch(() => '{}');
	const installed = (JSON.parse(listed || '{}') as Record<string, { version?: string }>).xcuitest?.version;
	if (installed === PINS.xcuitest) return;
	if (installed) await run('appium', ['driver', 'uninstall', 'xcuitest'], { timeout: 5 * 60000 });
	await steadily('appium', ['driver', 'install', `xcuitest@${PINS.xcuitest}`]);
}

interface Runtime {
	identifier: string;
	version: string;
	isAvailable: boolean;
	runtimeRoot: string;
}

async function runtimes(): Promise<Runtime[]> {
	return (JSON.parse(await xcrun(['simctl', 'list', 'runtimes', '-j'])) as { runtimes: Runtime[] }).runtimes;
}

async function available(version: string) {
	const id = runtimeId(version);
	return (await runtimes()).some((r) => r.identifier === id && r.isAvailable);
}

async function runtimeVersion(version: string) {
	const id = runtimeId(version);
	return (await runtimes()).find((r) => r.identifier === id)?.version ?? version;
}

async function ensureRuntime(version: string) {
	if (await available(version)) return;
	const source = runtimeSource(version);
	if (source.kind === 'xcodebuild') await run('xcodebuild', source.args, { timeout: 60 * 60000, stream: true });
	else await installPackage(version, source.url, source.size);
	await until(`the iOS ${version} runtime`, 120000, () => available(version), 2000);
}

/** Apple's older runtimes are packages whose payload is the runtime bundle itself. */
async function installPackage(version: string, url: string, size: number) {
	const xcode = Number(/Xcode (\d+)/.exec(await run('xcodebuild', ['-version']))?.[1]);
	if (!(xcode <= PACKAGE_MAX_XCODE))
		throw Error(`Apple's index says the iOS ${version} package runs with Xcode up to ${PACKAGE_MAX_XCODE}, and this runner has Xcode ${xcode}`);
	const dir = join(temp(), `ios-${version}`);
	const dmg = `${dir}.dmg`;
	const mount = `${dir}-mount`;
	const expanded = `${dir}-expanded`;
	await run('curl', ['-fL', '--retry', '3', url, '-o', dmg], { timeout: 60 * 60000 });
	const got = (await stat(dmg)).size;
	if (got !== size) throw Error(`${url} is ${got} bytes, not the ${size} Apple's index lists`);
	await run('hdiutil', ['attach', dmg, '-readonly', '-nobrowse', '-mountpoint', mount], { timeout: 10 * 60000 });
	try {
		const pkg = (await readdir(mount)).find((name) => name.endsWith('.pkg'));
		if (!pkg) throw Error(`No package in ${url}`);
		// Signed by Apple, or not installed.
		const signature = await run('pkgutil', ['--check-signature', join(mount, pkg)]);
		if (!/Status: signed/.test(signature) || !/Apple Root CA/.test(signature))
			throw Error(`${pkg} is not signed by Apple: ${signature}`);
		await run('pkgutil', ['--expand-full', join(mount, pkg), expanded], { timeout: 30 * 60000 });
	} finally {
		await run('hdiutil', ['detach', mount]).catch(() => '');
		await rm(dmg, { force: true });
	}
	// Found by its layout rather than by a file name.
	const root = (await run('find', [expanded, '-type', 'd', '-path', '*/Contents/Resources/RuntimeRoot', '-print', '-quit'])).trim();
	if (!root) throw Error(`No runtime bundle in ${url}: ${await run('find', [expanded, '-maxdepth', '3', '-type', 'd'])}`);
	const bundle = root.slice(0, -'/Contents/Resources/RuntimeRoot'.length);
	if (!existsSync(join(bundle, 'Contents/Info.plist'))) throw Error(`${bundle} is not a runtime bundle`);
	const runtimesDir = '/Library/Developer/CoreSimulator/Profiles/Runtimes';
	await run('sudo', ['mkdir', '-p', runtimesDir]);
	await run('sudo', ['mv', bundle, `${runtimesDir}/iOS ${version}.simruntime`]);
}

/** WDA built for testing once per runner (reused when this runner built it already). */
async function buildWda(): Promise<string> {
	const wda = join(temp(), 'wda');
	if (existsSync(join(wda, 'Build/Products/Debug-iphonesimulator/WebDriverAgentRunner-Runner.app'))) return wda;
	const driver = join(appiumHome(), 'node_modules/appium-xcuitest-driver');
	const project = [
		join(driver, 'node_modules/appium-webdriveragent/WebDriverAgent.xcodeproj'),
		join(appiumHome(), 'node_modules/appium-webdriveragent/WebDriverAgent.xcodeproj')
	].find((path) => existsSync(path));
	if (!project) throw Error(`WebDriverAgent.xcodeproj is not where the XCUITest driver keeps it (${driver})`);
	await run(
		'xcodebuild',
		['build-for-testing', '-project', project, '-scheme', 'WebDriverAgentRunner', '-derivedDataPath', wda, '-destination', 'generic/platform=iOS Simulator', '-quiet'],
		{ timeout: 40 * 60000, stream: true }
	);
	return wda;
}

/**
 * Firefox, built by a job of its own and handed over (MYBICOCCA_FIREFOX_APP); one of the test apps;
 * nothing for Safari, the runtime's own.
 */
async function browserApp(target: IosTarget): Promise<string | undefined> {
	const out = join(temp(), 'ios-apps');
	if (target.browser === 'firefox') {
		// Built once by a job of its own, on the image with the tag's Xcode: an iOS job only installs it.
		const given = process.env[ENV.firefox];
		if (!given)
			throw Error(
				`Firefox for iOS is installed from ${ENV.firefox}, which is not set: the Firefox build job makes it (bash src/devices/ios/firefox.sh ${PINS.firefox} "$RUNNER_TEMP/firefox" ${PINS.firefoxXcode})`
			);
		if (!existsSync(join(given, 'Info.plist'))) throw Error(`${ENV.firefox} is ${given}, which is no app`);
		return given;
	}
	if (target.browser === 'wkwebview' || target.browser === 'sfsafariviewcontroller') {
		const built = await run('bash', [here('apps/build.sh'), APPS[target.browser].name, out], { timeout: 20 * 60000, stream: true });
		return lastLine(built);
	}
	return undefined;
}

const lastLine = (text: string) => text.trim().split('\n').pop()!.trim();

async function createSimulator(target: IosTarget): Promise<string> {
	const name = `CI ${target.id}`;
	const sim = simctl();
	// A simulator left by an earlier run on this machine (a local reproduction) is replaced: every run
	// starts from the same cold boot.
	const devices = Object.values(await sim.getDevices()).flat();
	for (const old of devices.filter((d) => d.name === name)) {
		const s = simctl(old.udid);
		await s.shutdownDevice().catch(() => {});
		await s.deleteDevice();
	}
	const types = JSON.parse(await xcrun(['simctl', 'list', 'devicetypes', '-j'])) as { devicetypes: { name: string; identifier: string }[] };
	const type = types.devicetypes.find((t) => t.name === target.device);
	if (!type) throw Error(`This Xcode has no simulator device type named ${target.device}`);
	return sim.createDevice(name, type.identifier, target.version, { timeout: 60000 });
}

/**
 * Boots and waits until SpringBoard accepts app launches (before XCTest starts): 20 minutes at most at
 * the first boot, 10 at a restart. The first boot of a runtime just downloaded builds its caches for
 * minutes: an iPad's on iOS 26.0 was not done after 10 twice, and provisioning's second try deleted the
 * simulator and began again from nothing (ios-26.0-tablet-1-part2, CI run 51976516744). How long the
 * boot took is said.
 */
export async function boot(udid: string, target: IosTarget, token?: Token, settleMs = 8 * 60_000, beforeMs = 5 * 60_000, bootMs = 20 * 60_000) {
	const s = sim(udid, token);
	const relieved = heavy(target.version);
	// No other simulator left and the machine settled before the boot.
	const lines = relieved
		? [
				switchOff(udid, (await runtimes()).find((r) => r.identifier === runtimeId(target.version))!.runtimeRoot),
				await beforeBoot(udid, () => run('ps', ['-axo', 'command='], { timeout: 15_000 }), undefined, beforeMs)
			]
		: [];
	await s.bootDevice().catch((error: Error) => {
		if (!/current state: Booted/i.test(error.message)) throw error;
	});
	const started = Date.now();
	await answered("The simulator's boot", bootMs, () => s.startBootMonitor({ timeout: bootMs, shouldPreboot: true }));
	console.log(`The simulator booted in ${Math.round((Date.now() - started) / 1000)} s`);
	// The machine is let settle before Safari, WebDriverAgent and the first page (loadOff.ts).
	if (relieved) {
		lines.push(`The machine ${await settle(undefined, settleMs)}`);
		for (const line of lines) console.log(line);
		try {
			writeLoadOff(target.id, lines);
		} catch (error) {
			console.log(`What was taken off is not in the report: ${messageOf(error)}`);
		}
	}
	await s.launchApp(SAFARI, 10);
	await delay(firstLife(target.version));
	await s.terminateApp(SAFARI).catch(() => {});
}

/** Shuts the simulator down and boots it again, then configures it as provisioning did. */
export async function reboot(udid: string, target: IosTarget, token?: Token) {
	const s = sim(udid, token);
	await s.shutdownDevice().catch(() => {});
	await until('the simulator to shut down', 120000, async () => {
		const device = Object.values(await s.getDevices()).flat().find((d) => d.udid === udid);
		return !device || /shutdown/i.test(device.state);
	});
	// A restart has 20 minutes in all (suite/context.ts RESTART_TIMEOUT), the boot itself up to 10 of them:
	// 3 before the boot (the 1-minute load falls by e a minute at best: from 170 to 6 takes 3.3) and 1 after,
	// not 5 and 8 as at the first boot.
	await boot(udid, target, token, 60_000, 3 * 60_000, 10 * 60_000);
	await configure(udid, target, token);
}

/**
 * Every setting provisioning makes on a booted simulator, with the browser stopped. The bar is
 * written only where the configuration names a position: without one (iPads on iPadOS 26.0 to 26.3,
 * which offer none) Safari keeps its own layout.
 */
export async function configure(udid: string, target: IosTarget, token?: Token) {
	const s = sim(udid, token);
	const app = bundleOf(target);
	for (const bundle of new Set([SAFARI, app])) await s.terminateApp(bundle).catch(() => {});
	for (const { domain, values } of PREVENT) for (const args of defaultsArgs(values)) await s.spawnProcess(['defaults', 'write', domain, ...args]);
	// The system's answer, so no system prompt comes; the page then hears a refusal.
	for (const bundle of new Set([SAFARI, app])) await s.revokePermission(bundle, 'location');
	// Safari's database exists once Safari has loaded a page; the device writes it then (`cameraDenied`).
	if (target.browser === 'safari') await cameraDenied(udid, false, token);
	const own =
		target.browser === 'firefox'
			? { name: 'Firefox', plist: await firefoxPlist(udid, token), values: FIREFOX_PREVENT }
			: target.browser === 'safari' && isTablet(target)
				? { name: 'Safari', plist: await safariPlist(udid, token), values: SAFARI_IPAD_PREVENT }
				: undefined;
	if (own) {
		await writeDefaults(udid, own.plist, own.values, token);
		for (const [key, value] of Object.entries(own.values)) {
			const read = await readDefault(udid, own.plist, key, token);
			if (!defaultsEqual(read, value)) throw Error(`${own.name}'s ${key} reads ${read ?? 'nothing'} after it was set to ${value}`);
		}
	}
	for (const args of screenCommands(udid, target.screen)) await host(token, 'screen', () => xcrun(args));
	if (target.screen.bars) await writeBars(udid, target, target.screen.bars, token);
}

async function writeDefaults(udid: string, plist: string, values: Record<string, number | boolean | string>, token?: Token) {
	// Through the simulator's own defaults, so its preferences daemon holds no older copy.
	for (const args of defaultsArgs(values)) await sim(udid, token).spawnProcess(['defaults', 'write', plist, ...args]);
}

/** Reads one key of a plist through the simulator's defaults; undefined when it is not there. */
export async function readDefault(udid: string, plist: string, key: string, token?: Token): Promise<string | undefined> {
	const read = await sim(udid, token)
		.spawnProcess(['defaults', 'read', plist, key])
		.then((r) => r.stdout.trim())
		.catch((error: unknown) => {
			if (error instanceof Abandoned) throw error;
			return undefined;
		});
	return read === undefined || read === '' ? undefined : read;
}

/** The simulator's data folder, where app containers live. */
function dataFolder(udid: string) {
	const set = process.env.SIMCTL_DEVICE_SET ?? join(homedir(), 'Library/Developer/CoreSimulator/Devices');
	return join(set, udid, 'data');
}

/** Files of that name under the simulator's app containers. */
async function containerFiles(udid: string, name: string, token?: Token) {
	return (await host(token, 'find', () => run('find', [join(dataFolder(udid), 'Containers'), '-type', 'f', '-name', name])).catch((error: unknown) => {
		if (error instanceof Abandoned) throw error;
		return '';
	}))
		.split('\n')
		.filter(Boolean);
}

/**
 * Safari's per-site camera answer defaults to Deny in PerSitePreferences.db. The database moved from
 * Safari's data container to its group container (MobileSafari's migrator, level 106), so it is found
 * by name. Its table's shape is checked and the value read back: anything else fails loudly. Safari
 * must be stopped (it keeps the database open). Returns whether a database was there; with
 * `required`, none is an error.
 */
export async function cameraDenied(udid: string, required: boolean, token?: Token): Promise<boolean> {
	const found = await containerFiles(udid, 'PerSitePreferences.db', token);
	if (!found.length) {
		if (required) throw Error('Safari has no PerSitePreferences.db after loading a page: the camera cannot be denied before the run');
		return false;
	}
	for (const db of found) {
		const schema = await host(token, 'sqlite3', () => run('sqlite3', [db, CAMERA_SCHEMA_SQL]));
		if (!cameraSchemaOk(schema)) throw Error(`${db} has no default_preferences (preference, default_value) table: ${schema.trim() || 'no such table'}`);
		await host(token, 'sqlite3', () => run('sqlite3', [db, CAMERA_DENIED_SQL]));
		const value = (await host(token, 'sqlite3', () => run('sqlite3', [db, CAMERA_READ_SQL]))).trim();
		if (value !== '1') throw Error(`${db} kept the camera's default at ${value || 'nothing'} after it was set to 1 (Deny)`);
	}
	return true;
}

/** Takes from Safari what it keeps for single sites (page zoom, desktop site). Safari must be stopped. Returns the tables emptied. */
export async function forgetSitePreferences(udid: string, token?: Token): Promise<string[]> {
	const emptied: string[] = [];
	for (const db of await containerFiles(udid, 'PerSitePreferences.db', token)) {
		const tables = (await host(token, 'sqlite3', () => run('sqlite3', [db, SITE_TABLES_SQL]))).split('\n').map((line) => line.trim()).filter(Boolean);
		if (tables.length) await host(token, 'sqlite3', () => run('sqlite3', [db, forgetSitesSql(tables)]));
		emptied.push(...tables);
	}
	return emptied;
}

/** Whether every PerSitePreferences.db already denies the camera (read only: Safari may run). */
export async function cameraIsDenied(udid: string, token?: Token): Promise<boolean> {
	const found = await containerFiles(udid, 'PerSitePreferences.db', token);
	if (!found.length) return false;
	for (const db of found) if ((await host(token, 'sqlite3', () => run('sqlite3', ['-readonly', db, CAMERA_READ_SQL]).catch(() => ''))).trim() !== '1') return false;
	return true;
}

/** Safari's container plist, read once at Safari's launch. */
async function safariPlist(udid: string, token?: Token) {
	const container = await sim(udid, token).getAppContainer(SAFARI, 'data');
	return join(container.trim(), 'Library/Preferences/com.apple.mobilesafari.plist');
}

/** A path simctl gives, as a plain path: `appinfo` gives its containers as file URLs. */
const plainPath = (path: string) => (path.startsWith('file://') ? decodeURIComponent(new URL(path).pathname) : path).replace(/\/+$/, '');

/**
 * Where Firefox keeps its app group's defaults (FIREFOX_GROUP), from what simctl says of the installed
 * app (`appinfo`, its GroupContainers) and its data container: the group's own container where there is
 * one; else the app's data container, where an app whose build has no app group entitlement (the job's
 * own simulator build, signed ad hoc) keeps the defaults of a group it names. Undefined: neither is there.
 */
export function firefoxDefaults(info: { GroupContainers?: Record<string, unknown> } | undefined, data: string): { plist: string; from: string } | undefined {
	const group = info?.GroupContainers?.[FIREFOX_GROUP];
	const file = `Library/Preferences/${FIREFOX_GROUP}.plist`;
	if (typeof group === 'string' && group) return { plist: join(plainPath(group), file), from: 'its app group container, from simctl appinfo' };
	if (data) return { plist: join(plainPath(data), file), from: "its data container: the build has no container for the app group" };
	return undefined;
}

/**
 * Firefox's app group defaults: the group's container, which exists once Firefox has started, asked of
 * get_app_container; else as `firefoxDefaults` finds them. Its first answer on Xcode 27 was simctl's
 * usage text for the group (ios-27.2-phone-firefox in CI run 51976516744, the first run where Firefox
 * was installed at all). Fails saying what simctl knows of the app.
 */
async function firefoxPlist(udid: string, token?: Token) {
	const s = sim(udid, token);
	const quiet = <T>(fallback: T) => (error: unknown): T => {
		if (error instanceof Abandoned) throw error;
		return fallback;
	};
	const group = () => s.getAppContainer(FENNEC, FIREFOX_GROUP).then((c) => c.trim(), quiet(''));
	let container = await group();
	if (!container) {
		await s.launchApp(FENNEC, 5);
		await s.terminateApp(FENNEC).catch(() => {});
		container = await group();
	}
	if (container) return join(container, `Library/Preferences/${FIREFOX_GROUP}.plist`);
	const info = await s.appInfo(FENNEC).catch(quiet(undefined));
	const data = await s.getAppContainer(FENNEC, 'data').then((c) => c.trim(), quiet(''));
	const found = firefoxDefaults(info as { GroupContainers?: Record<string, unknown> } | undefined, data);
	if (!found) throw Error(`Firefox for iOS has no container for its app group ${FIREFOX_GROUP}, nor a data container; simctl appinfo says: ${info ? JSON.stringify(info).slice(0, 600) : 'nothing (not installed?)'}`);
	console.log(`Firefox's app group defaults: ${found.from} (${found.plist})`);
	return found.plist;
}

/**
 * Writes the browser's bar position where it reads it at launch, with the browser stopped. Returns
 * the plist and values written, or why the position does not exist (nothing is written then).
 */
export async function writeBars(udid: string, target: IosTarget, where: NonNullable<Screen['bars']>, token?: Token) {
	const plan = barsPlan(target, target.version, where);
	if ('unsupported' in plan) return plan;
	await sim(udid, token).terminateApp(bundleOf(target)).catch((error: unknown) => {
		if (error instanceof Abandoned) throw error;
	});
	const plist = plan.plist === 'safari' ? await safariPlist(udid, token) : await firefoxPlist(udid, token);
	await writeDefaults(udid, plist, plan.values, token);
	return { plist, values: plan.values };
}

/**
 * Takes back what `writeBars` wrote for a position, so the browser keeps its own layout again (a
 * configuration that names none). Returns whether anything was written for it.
 */
export async function unwriteBars(udid: string, target: IosTarget, where: NonNullable<Screen['bars']>, token?: Token) {
	const plan = barsPlan(target, target.version, where);
	if ('unsupported' in plan) return false;
	await sim(udid, token).terminateApp(bundleOf(target)).catch((error: unknown) => {
		if (error instanceof Abandoned) throw error;
	});
	const plist = plan.plist === 'safari' ? await safariPlist(udid, token) : await firefoxPlist(udid, token);
	for (const key of Object.keys(plan.values)) {
		await sim(udid, token).spawnProcess(['defaults', 'delete', plist, key]).catch((error: unknown) => {
			if (error instanceof Abandoned) throw error;
		});
		if ((await readDefault(udid, plist, key, token)) !== undefined) throw Error(`${key} is still in ${plist} after it was deleted`);
	}
	return true;
}

/** The files Safari keeps its open tabs in: before Safari 15, and from it. */
export const SAFARI_TAB_FILES = ['BrowserState.db', 'BrowserState.db-wal', 'BrowserState.db-shm', 'SafariTabs.db', 'SafariTabs.db-wal', 'SafariTabs.db-shm'];

/**
 * Safari restores its tabs at launch: with the databases of its tabs gone it starts with one. A
 * simulator keeps them in its own Library/Safari, outside every app's container (17.5, 18.6
 * and 26.0, 25 Dec 2026); looked for in the containers alone, none was ever found, and tabs of runs
 * before came back beside the page (up to three on the 18.6 iPad and four on the 15.5 one).
 */
export async function clearSafariTabs(udid: string, token?: Token) {
	// Safari 15 and later keep their tabs in SafariTabs.db (with tab groups); BrowserState.db alone left
	// every tab of the run to come back at each start (CI run 51478606835, iPadOS 15.5: four and more
	// tabs, a blank one in front of the app's page, "warm visit services" waiting for a heading).
	for (const name of SAFARI_TAB_FILES)
		for (const file of [join(dataFolder(udid), 'Library/Safari', name), ...(await containerFiles(udid, name, token))])
			await host(token, 'rm', () => rm(file, { force: true }));
}

/** Where Firefox keeps its open tabs (its TabFileManager.swift), from where its defaults are. */
export const firefoxTabs = (plist: string) => ['window-data', 'window-data-backup', 'tab-session-data'].map((name) => join(plist, '../../../profile.profile', name));

/**
 * Firefox restores its tabs at launch as well: a sign-in window's tab that a failed scenario left came back
 * beside the page at every start, two of them could be the browser's, and 272 scenarios were not run
 * (ios-26.5-phone-firefox, another Mac, 29 Dec 2026).
 */
export async function clearFirefoxTabs(udid: string, token?: Token) {
	for (const folder of firefoxTabs(await firefoxPlist(udid, token))) await host(token, 'rm', () => rm(folder, { recursive: true, force: true }));
}

/** Home Screen web apps added by earlier installs (their web clips), removed; true if any was. */
export async function removeWebClips(udid: string, token?: Token): Promise<boolean> {
	const clips = join(dataFolder(udid), 'Library/WebClips');
	const old = (await host(token, 'readdir', () => readdir(clips)).catch((error: unknown) => {
		if (error instanceof Abandoned) throw error;
		return [] as string[];
	})).filter((name) => name.endsWith('.webclip'));
	for (const name of old) await host(token, 'rm', () => rm(join(clips, name), { recursive: true, force: true }));
	return old.length > 0;
}

/**
 * The crash report of the simulator's GPU stand-in (SimMetalHost) or of WebKit's GPU process written
 * since then, if any: its name. After one, the page draws and answers nothing more (iOS 18.6 and 26.5
 * on macOS 26 hosts, CI run 51154186076: reports within seconds of the map page's start, the scenario
 * given up only 15 minutes later).
 */
export async function gpuCrashSince(since: Date): Promise<string | undefined> {
	const reports = join(homedir(), 'Library/Logs/DiagnosticReports');
	for (const name of await readdir(reports).catch(() => [] as string[])) {
		if (!/^(SimMetalHost|com\.apple\.WebKit\.GPU)-.*\.ips$/.test(name)) continue;
		const info = await stat(join(reports, name)).catch(() => undefined);
		if (info?.isFile() && info.mtime >= since) return name;
	}
	return undefined;
}

/**
 * Whether a crash report is of the browser, the driver, or what both stand on: with the simulator's own shell
 * WebDriverAgent goes too (SpringBoard, iPadOS 27.0, CI run 52878852159, four times).
 */
export const tellsOfTheBrowser = (name: string) =>
	/webkit|safari|simmetal|mtlsim|fennec|firefox|ci\.compat|springboard|backboardd|webdriveragent/i.test(name) || TEST_APP_REPORT.test(name);

/**
 * Whether a line of the simulator's log may tell of a browser's end. "Default" is no fault: XCTest writes hundreds of
 * such lines a second, and they were all that the last 300 lines kept held (CI run 52878852159).
 */
export const tellsOfACrash = (line: string) => /crash|terminat|exceeded|jetsam|context lost|GPU process|\bfault/i.test(line);

/**
 * What Safari, WebKit and the host's GPU stand-in left when a page killed them; without it a crash
 * is only a blank screen.
 */
export async function collectCrashes(udid: string, dir: string, since: Date, token?: Token) {
	token?.check('collecting crash evidence');
	const out = join(dir, 'crashes');
	await mkdir(out, { recursive: true });
	const reports = join(homedir(), 'Library/Logs/DiagnosticReports');
	for (const name of await readdir(reports).catch(() => [] as string[])) {
		if (!tellsOfTheBrowser(name)) continue;
		const file = join(reports, name);
		const info = await stat(file).catch(() => undefined);
		if (info?.isFile() && info.mtime >= since) await copyFile(file, join(out, basename(file))).catch(() => {});
	}
	const minutes = `${Math.max(3, Math.ceil((Date.now() - since.getTime()) / 60000))}m`;
	const host = await run('log', ['show', '--last', minutes, '--style', 'compact', '--predicate', 'process CONTAINS "SimMetalHost"'], { timeout: 120000 }).catch(() => '');
	await writeFile(join(out, 'simmetalhost.log'), host.split('\n').slice(-300).join('\n'));
	const guest = await xcrun(
		['simctl', 'spawn', udid, 'log', 'show', '--last', minutes, '--style', 'compact', '--predicate', 'process CONTAINS "WebKit" OR process == "MobileSafari"'],
		{ timeout: 120000 }
	).catch(() => '');
	await writeFile(
		join(out, 'webkit.log'),
		guest
			.split('\n')
			.filter(tellsOfACrash)
			.slice(-300)
			.join('\n')
	);
}

/**
 * What xcodebuild and the simulator left when WDA did not start. Appium passes on only xcodebuild's
 * last words ("The test runner hung before establishing connection", code 65: every iOS 16.4 session
 * with Xcode 26.6, whose result bundle held the runner's spindump, suspended at its first instruction);
 * the why is in the test run's result bundle and in the runner's and testmanagerd's
 * log in the simulator. Waits for xcodebuild to finish writing the bundle (the client can give up
 * on the session first), then keeps the bundles of this attempt, their summaries, that log and the
 * runner's crash reports under `<dir>/wda`.
 */
export async function collectWdaFailure(udid: string, wda: string, dir: string, since: Date) {
	const out = join(dir, 'wda');
	await mkdir(out, { recursive: true });
	await until('xcodebuild to end', 120000, async () => !(await run('pgrep', ['-f', 'xcodebuild test-without-building']).catch(() => '')).trim(), 2000).catch(
		() => {}
	);
	const tests = join(wda, 'Logs/Test');
	for (const name of await readdir(tests).catch(() => [] as string[])) {
		if (!name.endsWith('.xcresult')) continue;
		const bundle = join(tests, name);
		const info = await stat(bundle).catch(() => undefined);
		if (!info || info.mtime < since || existsSync(join(out, name))) continue;
		await cp(bundle, join(out, name), { recursive: true }).catch(() => {});
		const summary = await xcrun(['xcresulttool', 'get', 'test-results', 'summary', '--path', bundle, '--compact'], { timeout: 120000 }).catch(
			(error: unknown) => `xcresulttool: ${messageOf(error)}`
		);
		await writeFile(join(out, `${name}.summary.json`), summary);
	}
	const minutes = `${Math.max(3, Math.ceil((Date.now() - since.getTime()) / 60000))}m`;
	const stamp = since.toISOString().replace(/[:.]/g, '-');
	const guest = await xcrun(
		[
			'simctl',
			'spawn',
			udid,
			'log',
			'show',
			'--last',
			minutes,
			'--style',
			'compact',
			'--predicate',
			'process BEGINSWITH "WebDriverAgentRunner" OR process == "testmanagerd" OR eventMessage CONTAINS "WebDriverAgentRunner"'
		],
		{ timeout: 180000 }
	).catch((error: unknown) => `log show: ${messageOf(error)}`);
	await writeFile(join(out, `simulator-${stamp}.log`), guest.split('\n').slice(-5000).join('\n'));
	const reports = join(homedir(), 'Library/Logs/DiagnosticReports');
	for (const name of await readdir(reports).catch(() => [] as string[])) {
		if (!/WebDriverAgentRunner|testmanagerd|XCTRunner/i.test(name) && !TEST_APP_REPORT.test(name)) continue;
		const file = join(reports, name);
		const info = await stat(file).catch(() => undefined);
		if (info?.isFile() && info.mtime >= since) await copyFile(file, join(out, basename(file))).catch(() => {});
	}
	console.log(`WDA did not start: its result bundle and the simulator's log are in ${out}`);
}

/** At the end of the job: the simulator goes. */
export async function cleanup(udid: string) {
	const sim = simctl(udid);
	await sim.shutdownDevice().catch(() => {});
	await sim.deleteDevice();
}
