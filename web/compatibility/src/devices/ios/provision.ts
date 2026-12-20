// Readies the hosted Mac for one iOS target, in TypeScript what apple.sh and run.sh did in shell:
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
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, release, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Screen } from '../../config/schema.ts';
import type { SiteOptions } from '../../site/contract.ts';
import { bundleOf } from './capabilities.ts';
import { retry, run, simctl, until, xcrun } from './shell.ts';
import {
	APPS,
	CAMERA_DENIED_SQL,
	CAMERA_READ_SQL,
	CAMERA_SCHEMA_SQL,
	FENNEC,
	FIREFOX_GROUP,
	FIREFOX_PREVENT,
	PACKAGE_MAX_XCODE,
	PINS,
	PREVENT,
	SAFARI,
	barsPlan,
	cameraSchemaOk,
	defaultsArgs,
	noWebGL,
	runtimeId,
	runtimeSource,
	screenCommands,
	xcodeFor,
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

const temp = () => process.env.RUNNER_TEMP ?? tmpdir();
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const appiumHome = () => process.env.APPIUM_HOME ?? join(homedir(), '.appium');

/** The site's options this target needs: no WebGL where the simulator's GPU stand-in cannot draw the map. */
export function siteOptions(target: IosTarget): Pick<SiteOptions, 'noWebGL'> {
	return { noWebGL: noWebGL(target.device, Number(release().split('.')[0])) };
}

export async function provision(target: IosTarget): Promise<Provisioned> {
	await selectXcode(target.version);
	console.log(await run('xcodebuild', ['-version']));
	await installAppium();
	await ensureRuntime(target.version);
	const wda = await buildWda();
	const app = await browserApp(target);
	const udid = await createSimulator(target);
	await boot(udid);
	if (app) await simctl(udid).installApp(app);
	const version = await runtimeVersion(target.version);
	await configure(udid, target);
	return { udid, version, wda };
}

/** Xcode 16.2 for iOS 16.4, whose actool needs the 18.2 platform to compile WDA's icons. */
async function selectXcode(version: string) {
	const xcode = xcodeFor(version);
	if (!xcode) return;
	if (!existsSync(xcode.app)) throw Error(`iOS ${version} needs ${xcode.app} (WDA built with newer Xcodes fails to attach), which this runner does not have`);
	await run('sudo', ['xcode-select', '--switch', `${xcode.app}/Contents/Developer`]);
	// CoreSimulator restarts after the switch and refuses connections for a moment.
	await retry(5, 20000, async () => {
		await xcrun(['simctl', 'list', 'runtimes']).catch(() => '');
		await run('xcodebuild', ['-downloadPlatform', 'iOS', '-buildVersion', xcode.platform], { timeout: 40 * 60000, stream: true });
	});
}

/** Appium and the XCUITest driver at their pins. */
async function installAppium() {
	const version = (await run('appium', ['--version']).catch(() => '')).trim();
	if (version !== PINS.appium) await run('npm', ['install', '-g', `appium@${PINS.appium}`], { timeout: 10 * 60000, stream: true });
	const listed = await run('appium', ['driver', 'list', '--installed', '--json']).catch(() => '{}');
	const installed = (JSON.parse(listed || '{}') as Record<string, { version?: string }>).xcuitest?.version;
	if (installed === PINS.xcuitest) return;
	if (installed) await run('appium', ['driver', 'uninstall', 'xcuitest'], { timeout: 5 * 60000 });
	await run('appium', ['driver', 'install', `xcuitest@${PINS.xcuitest}`], { timeout: 15 * 60000, stream: true });
}

interface Runtime {
	identifier: string;
	version: string;
	isAvailable: boolean;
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

/** Apple's older runtimes are packages whose payload is the runtime bundle itself (apple.sh). */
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
		// Signed by Apple, or not installed (apple.sh).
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
 * Firefox, built elsewhere and handed over (MYBICOCCA_FIREFOX_APP), or built here; one of the test
 * apps; nothing for Safari, the runtime's own.
 */
async function browserApp(target: IosTarget): Promise<string | undefined> {
	const out = join(temp(), 'ios-apps');
	if (target.browser === 'firefox') {
		const given = process.env[ENV.firefox];
		if (given) {
			if (!existsSync(join(given, 'Info.plist'))) throw Error(`${ENV.firefox} is ${given}, which is no app`);
			return given;
		}
		return buildFirefox(out);
	}
	if (target.browser === 'wkwebview' || target.browser === 'sfsafariviewcontroller') {
		const built = await run('bash', [here('apps/build.sh'), APPS[target.browser].name, out], { timeout: 20 * 60000, stream: true });
		return lastLine(built);
	}
	return undefined;
}

/** Firefox for iOS from its pinned tag (firefox.sh); needs the Xcode the tag builds with. */
export async function buildFirefox(out: string): Promise<string> {
	const built = await run('bash', [here('firefox.sh'), PINS.firefox, out, PINS.firefoxXcode], { timeout: 150 * 60000, stream: true });
	return lastLine(built);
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

/** Boots and waits until SpringBoard accepts app launches (before XCTest starts). */
export async function boot(udid: string) {
	const sim = simctl(udid);
	await sim.bootDevice().catch((error: Error) => {
		if (!/current state: Booted/i.test(error.message)) throw error;
	});
	await sim.startBootMonitor({ timeout: 10 * 60000, shouldPreboot: true });
	await sim.launchApp(SAFARI, 10);
	await sim.terminateApp(SAFARI).catch(() => {});
}

/** Shuts the simulator down and boots it again, then configures it as provisioning did. */
export async function reboot(udid: string, target: IosTarget) {
	const sim = simctl(udid);
	await sim.shutdownDevice().catch(() => {});
	await until('the simulator to shut down', 120000, async () => {
		const device = Object.values(await sim.getDevices()).flat().find((d) => d.udid === udid);
		return !device || /shutdown/i.test(device.state);
	});
	await boot(udid);
	await configure(udid, target);
}

/** Every setting provisioning makes on a booted simulator, with the browser stopped. */
export async function configure(udid: string, target: IosTarget) {
	const sim = simctl(udid);
	const app = bundleOf(target);
	for (const bundle of new Set([SAFARI, app])) await sim.terminateApp(bundle).catch(() => {});
	for (const { domain, values } of PREVENT) for (const args of defaultsArgs(values)) await sim.spawnProcess(['defaults', 'write', domain, ...args]);
	// The system's answer, so no system prompt comes; the page then hears a refusal.
	for (const bundle of new Set([SAFARI, app])) await sim.revokePermission(bundle, 'location');
	// Safari's database exists once Safari has loaded a page; the device writes it then (`cameraDenied`).
	if (target.browser === 'safari') await cameraDenied(udid, false);
	if (target.browser === 'firefox') await writeDefaults(udid, await firefoxPlist(udid), FIREFOX_PREVENT);
	for (const args of screenCommands(udid, target.screen)) await xcrun(args);
	if (target.screen.bars) await writeBars(udid, target, target.screen.bars);
}

async function writeDefaults(udid: string, plist: string, values: Record<string, number | boolean | string>) {
	// Through the simulator's own defaults, so its preferences daemon holds no older copy.
	for (const args of defaultsArgs(values)) await simctl(udid).spawnProcess(['defaults', 'write', plist, ...args]);
}

/** Reads one key of a plist through the simulator's defaults; undefined when it is not there. */
export async function readDefault(udid: string, plist: string, key: string): Promise<string | undefined> {
	const read = await simctl(udid)
		.spawnProcess(['defaults', 'read', plist, key])
		.then((r) => r.stdout.trim())
		.catch(() => undefined);
	return read === undefined || read === '' ? undefined : read;
}

/** The simulator's data folder, where app containers live. */
function dataFolder(udid: string) {
	const set = process.env.SIMCTL_DEVICE_SET ?? join(homedir(), 'Library/Developer/CoreSimulator/Devices');
	return join(set, udid, 'data');
}

/** Files of that name under the simulator's app containers. */
async function containerFiles(udid: string, name: string) {
	return (await run('find', [join(dataFolder(udid), 'Containers'), '-type', 'f', '-name', name]).catch(() => '')).split('\n').filter(Boolean);
}

/**
 * Safari's per-site camera answer defaults to Deny in PerSitePreferences.db. The database moved from
 * Safari's data container to its group container (MobileSafari's migrator, level 106), so it is found
 * by name. Its table's shape is checked and the value read back: anything else fails loudly. Safari
 * must be stopped (it keeps the database open). Returns whether a database was there; with
 * `required`, none is an error.
 */
export async function cameraDenied(udid: string, required: boolean): Promise<boolean> {
	const found = await containerFiles(udid, 'PerSitePreferences.db');
	if (!found.length) {
		if (required) throw Error('Safari has no PerSitePreferences.db after loading a page: the camera cannot be denied before the run');
		return false;
	}
	for (const db of found) {
		const schema = await run('sqlite3', [db, CAMERA_SCHEMA_SQL]);
		if (!cameraSchemaOk(schema)) throw Error(`${db} has no default_preferences (preference, default_value) table: ${schema.trim() || 'no such table'}`);
		await run('sqlite3', [db, CAMERA_DENIED_SQL]);
		const value = (await run('sqlite3', [db, CAMERA_READ_SQL])).trim();
		if (value !== '1') throw Error(`${db} kept the camera's default at ${value || 'nothing'} after it was set to 1 (Deny)`);
	}
	return true;
}

/** Whether every PerSitePreferences.db already denies the camera (read only: Safari may run). */
export async function cameraIsDenied(udid: string): Promise<boolean> {
	const found = await containerFiles(udid, 'PerSitePreferences.db');
	if (!found.length) return false;
	for (const db of found) if ((await run('sqlite3', ['-readonly', db, CAMERA_READ_SQL]).catch(() => '')).trim() !== '1') return false;
	return true;
}

/** Safari's container plist, read once at Safari's launch. */
export async function safariPlist(udid: string) {
	const container = await simctl(udid).getAppContainer(SAFARI, 'data');
	return join(container.trim(), 'Library/Preferences/com.apple.mobilesafari.plist');
}

/** Firefox's app group defaults; the group's container exists once Firefox has started. */
export async function firefoxPlist(udid: string) {
	const sim = simctl(udid);
	let container = await sim.getAppContainer(FENNEC, FIREFOX_GROUP).catch(() => '');
	if (!container.trim()) {
		await sim.launchApp(FENNEC, 5);
		await sim.terminateApp(FENNEC).catch(() => {});
		container = await sim.getAppContainer(FENNEC, FIREFOX_GROUP);
	}
	return join(container.trim(), `Library/Preferences/${FIREFOX_GROUP}.plist`);
}

/**
 * Writes the browser's bar position where it reads it at launch, with the browser stopped. Returns
 * the plist and values written, or why the position does not exist (nothing is written then).
 */
export async function writeBars(udid: string, target: IosTarget, where: NonNullable<Screen['bars']>) {
	const plan = barsPlan(target, target.version, where);
	if ('unsupported' in plan) return plan;
	await simctl(udid).terminateApp(bundleOf(target)).catch(() => {});
	const plist = plan.plist === 'safari' ? await safariPlist(udid) : await firefoxPlist(udid);
	await writeDefaults(udid, plist, plan.values);
	return { plist, values: plan.values };
}

/** Safari restores its tabs at launch: with the database of its tabs gone it starts with one. */
export async function clearSafariTabs(udid: string) {
	for (const name of ['BrowserState.db', 'BrowserState.db-wal', 'BrowserState.db-shm'])
		for (const file of await containerFiles(udid, name)) await rm(file, { force: true });
}

/** Home Screen web apps added by earlier installs (their web clips), removed; true if any was. */
export async function removeWebClips(udid: string): Promise<boolean> {
	const clips = join(dataFolder(udid), 'Library/WebClips');
	const old = (await readdir(clips).catch(() => [] as string[])).filter((name) => name.endsWith('.webclip'));
	for (const name of old) await rm(join(clips, name), { recursive: true, force: true });
	return old.length > 0;
}

/**
 * What Safari, WebKit and the host's GPU stand-in left when a page killed them; without it a crash
 * is only a blank screen (apple.sh's `crashes`).
 */
export async function collectCrashes(udid: string, dir: string, since: Date) {
	const out = join(dir, 'crashes');
	await mkdir(out, { recursive: true });
	const reports = join(homedir(), 'Library/Logs/DiagnosticReports');
	for (const name of await readdir(reports).catch(() => [] as string[])) {
		if (!/webkit|safari|simmetal|mtlsim|fennec|firefox|ci\.compat/i.test(name)) continue;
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
			.filter((line) => /crash|terminat|exceeded|jetsam|context lost|GPU process|fault/i.test(line))
			.slice(-300)
			.join('\n')
	);
}

/** At the end of the job: the simulator goes. */
export async function cleanup(udid: string) {
	const sim = simctl(udid);
	await sim.shutdownDevice().catch(() => {});
	await sim.deleteDevice();
}
