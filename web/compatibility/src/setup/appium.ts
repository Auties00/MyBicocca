// Appium and a system's driver, with every package below them as appium/package-lock.json has it:
//
//   node src/setup/appium.ts android|ios
//
// Installed by name, npm took whatever was newest that minute for all that Appium asks for: a package just published
// that the registry did not hand out yet ended a job (CI run 53017330283: plist 6.0.5, 404), and a hijacked one would have run.
//
// appium/ is one npm project: Appium is its own, and each system's driver a workspace's, so a machine fetches only
// the driver it uses. It is Appium's home too: with no record of its extensions there (`npm ci` leaves none), Appium
// takes the drivers it finds in the home's node_modules, so nothing has to be registered.
//
// The versions are named in those package.json files alone. To change one: edit it there, and run
// `npm install --package-lock-only` in appium/ (with `--before=<a day a few days ago>`, so that nothing just published gets in).
//
// It runs before `npm ci`, so nothing it imports may need a package.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SetupStopped, markStopped, steadily } from './steadily.ts';

export type AppiumSystem = 'android' | 'ios';

/** The project, and Appium's home. A unit test names a stand-in's, so that it installs nothing. */
export const APPIUM_HOME = process.env.MYBICOCCA_TEST_APPIUM_HOME ?? fileURLToPath(new URL('../../appium', import.meta.url));

/** Each system's driver: its package, and the name Appium gives it. */
export const DRIVERS = {
	android: { name: 'appium-uiautomator2-driver', driver: 'uiautomator2' },
	ios: { name: 'appium-xcuitest-driver', driver: 'xcuitest' }
} as const;

const read = (...path: string[]) => JSON.parse(readFileSync(join(APPIUM_HOME, ...path, 'package.json'), 'utf8')) as { version?: string; dependencies: Record<string, string> };

/** The versions pinned: Appium's, and its driver's for a system. */
export const appiumPin = () => read().dependencies.appium;
export const driverPin = (system: AppiumSystem) => read(system).dependencies[DRIVERS[system].name];

const installed = (name: string) => (existsSync(join(APPIUM_HOME, 'node_modules', name, 'package.json')) ? read('node_modules', name).version : undefined);

/** Appium with its arguments, as a command of Node's: the same on every system, and never another Appium on PATH. */
const command = (args: readonly string[]) => [join(APPIUM_HOME, 'node_modules', 'appium', 'index.js'), ...args];
const env = () => ({ ...process.env, APPIUM_HOME });

/** Starts it, its words written to the open file `out`, or without one to be read from the process. */
export function startAppium(args: readonly string[], out: number | 'pipe' = 'pipe'): ChildProcess {
	return spawn(process.execPath, command(args), { stdio: ['ignore', out, out], env: env() });
}

/** Installs both at their pins, unless they are there, and asks Appium whether it has the driver. */
export async function installAppium(system: AppiumSystem) {
	const { name, driver } = DRIVERS[system];
	const version = driverPin(system);
	if (installed('appium') === appiumPin() && installed(name) === version) return;
	// The drivers' own code for the Mac is built in their packages: no install script is needed.
	await steadily('npm', ['ci', '--workspace', system, '--include-workspace-root', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: APPIUM_HOME });
	const listed = spawnSync(process.execPath, command(['driver', 'list', '--installed', '--json']), { env: env(), encoding: 'utf8', timeout: 120_000 });
	const found = (JSON.parse(listed.stdout || '{}') as Record<string, { version?: string }>)[driver]?.version;
	if (found !== version) throw Error(`Appium ${appiumPin()} has ${driver} ${found ?? 'not at all'}, not ${version}: ${listed.stderr.trim() || listed.error?.message || listed.stdout}`);
	console.log(`Appium ${appiumPin()} with ${driver} ${version}`);
}

if (import.meta.main) {
	const system = process.argv[2];
	if (system !== 'android' && system !== 'ios') {
		console.error('Usage: node src/setup/appium.ts android|ios');
		process.exit(2);
	}
	await installAppium(system).catch((error: unknown) => {
		if (error instanceof SetupStopped) markStopped(error);
		console.error((error as Error).message);
		process.exitCode = 1;
	});
}
