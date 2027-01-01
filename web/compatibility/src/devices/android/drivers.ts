// The driver processes: the Appium server (started by the workflow, or here when none answers),
// geckodriver for Firefox, and chromedriver for a Chromium browser on a DevTools socket Appium does
// not list (Opera): both pinned by hash, one process per session.
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { closeSync, existsSync, openSync } from 'node:fs';
import { chmod, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { messageOf } from '../../errors.ts';
import { freePort } from '../../net.ts';
import { installAppium, startAppium } from '../../setup/appium.ts';
import { exited } from '../../time.ts';
import { readLock } from '../../config/releases.ts';
import { installArtifact, resolveChromedriver } from '../releases.ts';
import { fetchPinned } from './download.ts';
import { CHROMEDRIVER_FOR_CHROME_138, GECKODRIVER } from './pins.ts';

/** Appium's address. The workflow starts it once per job (versions in the report's CI steps). */
export const APPIUM = { host: '127.0.0.1', port: Number(process.env.APPIUM_PORT ?? 4723) };

async function answers(url: string): Promise<boolean> {
	try {
		return (await fetch(url, { signal: AbortSignal.timeout(3000) })).ok;
	} catch {
		return false;
	}
}

/**
 * Starts a program, what it prints appended to `log`, and waits until `url` answers, looked for `looks`
 * times, `pause` ms apart. One that is not there or may not run is told by the child's `error` event:
 * with nobody listening it ended the whole process, every configuration with it, instead of this start.
 */
async function answering(what: string, log: string, url: string, start: (out: number) => ChildProcess, looks: number, pause: number): Promise<ChildProcess> {
	const out = openSync(log, 'a');
	let child: ChildProcess;
	try {
		child = start(out);
	} finally {
		// The child has a copy of its own.
		closeSync(out);
	}
	let refused: Error | undefined;
	child.on('error', (error) => (refused ??= error));
	for (let i = 0; i < looks && !refused; i++) {
		if (await answers(url)) return child;
		if (child.exitCode !== null) break;
		await delay(pause);
	}
	child.kill();
	throw Error(`${what} did not start${refused ? `: ${messageOf(refused)}` : ` (see ${log})`}`, { cause: refused });
}

/** Where the Appium server `ensureAppium` starts writes its log (appended, across starts). */
export const APPIUM_LOG = join(tmpdir(), 'appium.log');

/**
 * Makes sure an Appium server answers, starting one (src/setup/appium.ts, installed first where
 * it is missing) when none does: chromedriver downloads allowed, so each browser's Chromium gets its own driver.
 * Returns the process it started, if any, for `close` to end.
 */
export async function ensureAppium(log = APPIUM_LOG): Promise<ChildProcess | undefined> {
	const status = `http://${APPIUM.host}:${APPIUM.port}/status`;
	await installAppium('android');
	if (await answers(status)) return undefined;
	return answering(
		'Appium',
		log,
		status,
		(out) => startAppium(['--address', APPIUM.host, '--port', String(APPIUM.port), '--allow-insecure', 'uiautomator2:chromedriver_autodownload'], out),
		120,
		1000
	);
}

/**
 * Ends an Appium server `ensureAppium` started, and waits until it has exited and its port no longer
 * answers: the next `ensureAppium` (the prototype's next cold start, the next configuration) would
 * otherwise find the dying server still answering /status, start none, and have its session refused
 * (ECONNREFUSED, CI run 50828125237's Opera prototype).
 */
export async function stopAppium(server: ChildProcess | undefined): Promise<void> {
	if (!server) return;
	const exited = server.exitCode !== null || server.signalCode !== null ? Promise.resolve() : new Promise<void>((done) => server.once('exit', () => done()));
	server.kill();
	const killed = await Promise.race([exited.then(() => true), delay(15_000).then(() => false)]);
	if (!killed) {
		server.kill('SIGKILL');
		await Promise.race([exited, delay(5000)]);
	}
	const status = `http://${APPIUM.host}:${APPIUM.port}/status`;
	for (let i = 0; i < 20 && (await answers(status)); i++) await delay(500);
}

/** Where Appium keeps the chromedrivers it downloads. */
export function chromedriverDir(cache: string): string {
	return join(cache, 'chromedriver');
}

/** The pinned chromedriver binary (pins.ts `chromedriverPinFor`), unpacked once. */
export async function pinnedChromedriver(pin: typeof CHROMEDRIVER_FOR_CHROME_138, cache: string): Promise<string> {
	// Linux on CI; Windows on a person's machine, which runs the same targets on its own emulator.
	const windows = process.platform === 'win32';
	const build = windows ? pin.win64 : pin;
	const dir = join(cache, `chromedriver-pinned-${pin.version}`);
	const binary = windows ? join(dir, 'chromedriver-win64', 'chromedriver.exe') : join(dir, 'chromedriver-linux64', 'chromedriver');
	if (existsSync(binary)) return binary;
	const archive = await fetchPinned({ sha256: build.sha256, file: build.file, source: { kind: 'direct', url: build.url } }, cache);
	await mkdir(dir, { recursive: true });
	await promisify(execFile)('unzip', ['-o', '-q', archive, '-d', dir], { timeout: 60_000, killSignal: 'SIGKILL' });
	if (!windows) await chmod(binary, 0o755);
	return binary;
}

/** The pinned geckodriver binary, unpacked once. */
export async function geckodriver(version: keyof typeof GECKODRIVER, cache: string): Promise<string> {
	const pin = GECKODRIVER[version];
	const dir = join(cache, `geckodriver-${version}`);
	const binary = join(dir, 'geckodriver');
	if (existsSync(binary)) return binary;
	const archive = await fetchPinned({ sha256: pin.sha256, file: pin.file, source: { kind: 'direct', url: pin.url } }, cache);
	await mkdir(dir, { recursive: true });
	await promisify(execFile)('tar', ['xzf', archive, '-C', dir], { timeout: 60_000, killSignal: 'SIGKILL' });
	return binary;
}

/**
 * geckodriver's arguments. `--android-storage internal` (a command-line flag, deprecated but in every
 * geckodriver from 0.29 to 0.37.1; no capability takes it) puts the profile under /data/local/tmp.
 * The default ('auto' meaning the sdcard) fails from Android 11, whose sdcard is FUSE: adbd gives a
 * file pushed outside /data the owner fs_config names (root), its fchown fails as the shell user, and
 * the test_root mozdevice made has no setgid bit to excuse that ("adb error: fchown failed: Operation
 * not permitted", every cold start of the Firefox 115 and 122 prototypes). Under /data adbd changes
 * no owner. Firefox reaches a profile there on a rooted image: mozdevice finds `su` on the google_apis
 * images every Firefox target runs on, and sets SELinux permissive itself when it does.
 */
export function geckodriverArgs(port: number): string[] {
	return ['--host', '127.0.0.1', '--port', String(port), '--log', 'info', '--android-storage', 'internal'];
}

/** Starts geckodriver on a free port; it talks to the emulator through the adb server. */
export async function startGeckodriver(version: keyof typeof GECKODRIVER, cache: string, log = join(tmpdir(), 'geckodriver.log')) {
	const port = await freePort();
	return serve(await geckodriver(version, cache), geckodriverArgs(port), port, `geckodriver ${version}`, log);
}

/**
 * The chromedriver of a Chromium milestone, pinned by hash in releases.lock.json (Chrome for
 * Testing's, the one the desktop's Brave, Vivaldi and Opera use): a milestone not there fails naming
 * the command that pins it. Its Linux build drives Android through the adb server.
 */
export async function lockedChromedriver(milestone: number, cache: string): Promise<string> {
	return installArtifact(resolveChromedriver(readLock(), milestone), join(cache, 'chromedriver-locked'));
}

/** chromedriver's arguments; it logs to standard error, which goes to the log file. */
export function chromedriverArgs(port: number, disableBuildCheck = false): string[] {
	return [`--port=${port}`, ...(disableBuildCheck ? ['--disable-build-check'] : [])];
}

/** Starts chromedriver on a free port; it talks to the emulator through the adb server. */
export async function startChromedriver(executable: string, disableBuildCheck: boolean, log = join(tmpdir(), 'chromedriver.log')) {
	const port = await freePort();
	return serve(executable, chromedriverArgs(port, disableBuildCheck), port, 'chromedriver', log);
}

/** A driver of one session's own, on a port of this machine. Disposing it ends it, and waits until it has gone. */
export interface DriverServer extends AsyncDisposable {
	readonly process: ChildProcess;
	readonly port: number;
}

/** Starts a WebDriver server, its output in the log file, and waits until it answers on its port. */
export async function serve(binary: string, args: string[], port: number, what: string, log: string): Promise<DriverServer> {
	const child = await answering(what, log, `http://127.0.0.1:${port}/status`, (out) => spawn(binary, args, { stdio: ['ignore', out, out] }), 60, 500);
	return {
		process: child,
		port,
		async [Symbol.asyncDispose]() {
			child.kill('SIGKILL');
			await exited(child, 5000);
		}
	};
}
