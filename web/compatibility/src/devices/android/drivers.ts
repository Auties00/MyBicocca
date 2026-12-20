// The driver processes: the Appium server (started by the workflow, or here when none answers) and
// geckodriver for Firefox (pinned by hash, one process per session).
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { cacheDir, fetchPinned } from './download.ts';
import { GECKODRIVER } from './pins.ts';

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

/** Where Appium keeps the chromedrivers it downloads, cached by the workflow between runs. */
export function chromedriverDir(): string {
	return join(cacheDir(), 'chromedriver');
}

export async function freePort(): Promise<number> {
	return new Promise((done, fail) => {
		const server = createServer();
		server.once('error', fail);
		server.listen(0, '127.0.0.1', () => {
			const address = server.address();
			server.close(() => (address && typeof address === 'object' ? done(address.port) : fail(Error('No port'))));
		});
	});
}

/** The pinned geckodriver binary, unpacked once. */
export async function geckodriver(version: keyof typeof GECKODRIVER): Promise<string> {
	const pin = GECKODRIVER[version];
	const dir = join(cacheDir(), `geckodriver-${version}`);
	const binary = join(dir, 'geckodriver');
	if (existsSync(binary)) return binary;
	const archive = await fetchPinned({ sha256: pin.sha256, file: pin.file, source: { kind: 'direct', url: pin.url } });
	await mkdir(dir, { recursive: true });
	await promisify(execFile)('tar', ['xzf', archive, '-C', dir], { timeout: 60_000, killSignal: 'SIGKILL' });
	return binary;
}

/** Starts geckodriver on a free port; it talks to the emulator through the adb server. */
export async function startGeckodriver(version: keyof typeof GECKODRIVER, log = join(tmpdir(), 'geckodriver.log')) {
	const binary = await geckodriver(version);
	const port = await freePort();
	const child = spawn(binary, ['--host', '127.0.0.1', '--port', String(port), '--log', 'info'], {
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
