// The driver processes: the Appium server (started by the workflow, or here when none answers) and
// geckodriver for Firefox (pinned by hash, one process per session).
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream, existsSync } from 'node:fs';
import { chmod, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { freePort } from '../../net.ts';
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
 * Makes sure an Appium server answers, starting one (the `appium` on PATH) when none does, as the
 * workflow would: chromedriver downloads allowed, so each browser's Chromium gets its own driver.
 * Returns the process it started, if any, for `close` to end.
 */
export async function ensureAppium(log = join(tmpdir(), 'appium.log')): Promise<ChildProcess | undefined> {
	const status = `http://${APPIUM.host}:${APPIUM.port}/status`;
	if (await answers(status)) return undefined;
	const server = spawn(
		'appium',
		['--address', APPIUM.host, '--port', String(APPIUM.port), '--allow-insecure', 'uiautomator2:chromedriver_autodownload'],
		{ stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' }
	);
	const file = createWriteStream(log, { flags: 'a' });
	server.stdout?.pipe(file);
	server.stderr?.pipe(file);
	for (let i = 0; i < 120; i++) {
		if (await answers(status)) return server;
		if (server.exitCode !== null) break;
		await delay(1000);
	}
	server.kill();
	throw Error(`Appium did not start (see ${log})`);
}

/**
 * Ends an Appium server `ensureAppium` started, and waits until it has exited and its port no longer
 * answers: the next `ensureAppium` (the prototype's next cold start, the next configuration) would
 * otherwise find the dying server still answering /status, start none, and have its session refused
 * (ECONNREFUSED, CI run 50828125237's Samsung and Opera prototypes).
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

/** Where Appium keeps the chromedrivers it downloads, cached by the workflow between runs. */
export function chromedriverDir(cache: string): string {
	return join(cache, 'chromedriver');
}

/** The pinned chromedriver binary (pins.ts `chromedriverPinFor`), unpacked once. */
export async function pinnedChromedriver(pin: typeof CHROMEDRIVER_FOR_CHROME_138, cache: string): Promise<string> {
	const dir = join(cache, `chromedriver-pinned-${pin.version}`);
	const binary = join(dir, 'chromedriver-linux64', 'chromedriver');
	if (existsSync(binary)) return binary;
	const archive = await fetchPinned({ sha256: pin.sha256, file: pin.file, source: { kind: 'direct', url: pin.url } }, cache);
	await mkdir(dir, { recursive: true });
	await promisify(execFile)('unzip', ['-o', '-q', archive, '-d', dir], { timeout: 60_000, killSignal: 'SIGKILL' });
	await chmod(binary, 0o755);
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
	const binary = await geckodriver(version, cache);
	const port = await freePort();
	const child = spawn(binary, geckodriverArgs(port), {
		stdio: ['ignore', 'pipe', 'pipe']
	});
	const file = createWriteStream(log, { flags: 'a' });
	child.stdout?.pipe(file);
	child.stderr?.pipe(file);
	for (let i = 0; i < 60; i++) {
		if (await answers(`http://127.0.0.1:${port}/status`)) return { process: child, port };
		if (child.exitCode !== null) break;
		await delay(500);
	}
	child.kill();
	throw Error(`geckodriver ${version} did not start (see ${log})`);
}
