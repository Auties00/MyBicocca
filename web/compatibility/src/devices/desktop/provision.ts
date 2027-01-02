// Prepares the machine for a desktop target, before any configuration's process starts: the system
// packages and settings browsers need, the browser itself where the runner lacks it (an old release
// from the lockfile, Brave, Vivaldi or Opera from their makers, a Beta), its driver, and the
// policies. src/cli/run.ts calls `provision` once and hands what it returns to each `launch`.
//
// What changes the machine (packages, policies, sysctl, safaridriver --enable) runs only with
// `system: true`, which the CLI passes on CI runners: never on a developer's own machine.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Installed } from '../../config/env.ts';
import type { OldBrowser } from '../../config/support.ts';
import type { Target } from '../../config/schema.ts';
import { steadilySync } from '../../setup/steadily.ts';
import { Unsupported } from '../device.ts';
import { policySteps, writePolicies, type System } from './policies.ts';
import {
	changeMeaning,
	FRAME,
	hostedMode,
	needsVirtual,
	readDisplay,
	sizesText,
	sizeText,
	unheld,
	type Display,
	type Size
} from './display.ts';
import { clearDesktop, isHostedWindows } from './desktop.ts';
import {
	ensureScreen,
	holding,
	killTree,
	listProcesses,
	ownChild,
	processAt,
	processesWith,
	stopScreen
} from './processes.ts';
import { macScreen } from './macDisplay.ts';
import { NoVirtualDisplay, virtualScreen } from './virtualDisplay.ts';
import { readLock } from '../../config/releases.ts';
import { installArtifact, resolveChromedriver, resolveRelease } from '../releases.ts';

/**
 * Gives a Windows runner a screen that holds, at the target's scaling and besides the taskbar, the
 * target's window and the window of each viewport the suite proves drawn on the screen (display.ts
 * ON_SCREEN), the browser's frame and bars allowed for (FRAME). The hosted display is read first: a
 * target at 100% that one of its modes holds is given that mode, and no driver is installed. The
 * hosted display offers 1920×1080 at most, too small for a scaled target, and keeps Windows at 100%:
 * otherwise a virtual display takes its place, with Windows at the target's scaling
 * (virtualDisplay.ts). Where its driver cannot be installed or its display does not come, the hosted
 * display is used as before, and why is logged.
 */
async function windowsScreen(
	scale: number,
	cacheDir: string
): Promise<Pick<Installed, 'screen' | 'scaling'>> {
	const hosted = await readDisplay();
	if (!needsVirtual(hosted, scale)) {
		console.log(`The hosted display holds a target at ${Math.round(scale * 100)}%: no virtual display`);
		return { screen: await hostedScreen(hosted, scale) };
	}
	try {
		return await virtualScreen(scale, cacheDir);
	} catch (error) {
		if (!(error instanceof NoVirtualDisplay)) throw error;
		console.warn(`No virtual display, the hosted one is used: ${error.message}`);
		return { screen: await hostedScreen(await readDisplay(), scale) };
	}
}

/**
 * Sets the hosted display (the images start at 1024×768), as `before` read it, to the smallest
 * mode it offers that holds the screen's needs, and reads it back. Where none does it sets the largest: the configuration then
 * fails at start (screenCheck.ts), naming what does not fit and the modes offered, and
 * provisioning goes on. A mode that does not take fails provisioning. Windows stays at 100%: the
 * browser alone is scaled.
 */
async function hostedScreen(before: Display, scale: number): Promise<Size> {
	const { mode, fits, needs, reserved } = hostedMode(before, scale);
	const taken = needs.map((n) => `${n.what} takes ${sizeText(n.size)}`).join(', ');
	console.log(
		`The display offers ${sizesText(before.offered)} and is at ${sizeText(before.current)}, the taskbar keeping ${sizeText(reserved)} of it; at ${Math.round(scale * 100)}%, with the taskbar and ${sizeText(FRAME)} allowed for the browser's frame and bars, ${taken}: ${
			fits
				? `setting ${sizeText(mode)}`
				: `no mode holds them all, setting the largest, ${sizeText(mode)}, which cannot hold ${unheld(needs, mode).join(' and ')} (the configuration fails at start)`
		}`
	);
	const same = (a: Size, b: Size) => a.width === b.width && a.height === b.height;
	if (same(before.current, mode)) return mode;
	const after = await readDisplay(mode);
	if (after.set !== 0)
		throw Error(
			`Setting the display to ${sizeText(mode)} failed: ChangeDisplaySettingsEx returned ${after.set} (${changeMeaning(after.set ?? NaN)}); the display offers ${sizesText(after.offered)}`
		);
	if (!same(after.current, mode))
		throw Error(
			`The display is ${sizeText(after.current)} after setting ${sizeText(mode)}; it offers ${sizesText(after.offered)}`
		);
	return mode;
}

export interface ProvisionOptions {
	/** Where browsers and drivers are kept between runs (the CI cache). */
	cacheDir: string;
	/** Changes the machine: packages, policies, settings. Only on CI runners. */
	system?: boolean;
}

/** What brings packages, images and keys from the network, and so is not waited for without end. */
const NETWORK = new Set(['apt-get', 'docker', 'brew', 'winget', 'curl']);

function sh(
	command: string,
	args: string[],
	options: { root?: boolean; input?: string; env?: Record<string, string> } = {}
): string {
	const [program, all] =
		options.root && process.platform !== 'win32'
			? [
					'sudo',
					[
						...(options.env
							? ['env', ...Object.entries(options.env).map(([k, v]) => `${k}=${v}`)]
							: []),
						command,
						...args
					]
				]
			: [command, args];
	if (NETWORK.has(command)) {
		steadilySync(program, all);
		return '';
	}
	const done = spawnSync(program, all, {
		encoding: 'utf8',
		input: options.input,
		env: { ...process.env, ...options.env },
		maxBuffer: 1 << 26
	});
	if (done.error) throw done.error;
	if (done.status !== 0)
		throw Error(`${program} ${all.join(' ')} (${done.status}): ${done.stderr.trim().slice(-800)}`);
	return done.stdout;
}

/** Ubuntu's own apt sources: `sources.list` up to 22.04, `ubuntu.sources` (deb822) from 24.04. */
const UBUNTU_SOURCES = ['/etc/apt/sources.list', '/etc/apt/sources.list.d/ubuntu.sources'];

/**
 * Refreshes the apt lists of Ubuntu's own sources and of the source files named, not of every
 * source: the runner image carries third-party sources of its own, and one of them failing fails
 * the whole `apt-get update` (CI run 50856409011: packages.microsoft.com answered 403 for noble's
 * InRelease, exit code 100). The other sources' lists stay as they were (`List-Cleanup`).
 */
function aptUpdate(...sources: string[]) {
	for (const list of [...UBUNTU_SOURCES.filter((file) => existsSync(file)), ...sources])
		sh(
			'apt-get',
			[
				'update',
				'-qq',
				'-o',
				`Dir::Etc::sourcelist=${list}`,
				'-o',
				'Dir::Etc::sourceparts=/dev/null',
				'-o',
				'APT::Get::List-Cleanup=0'
			],
			{ root: true }
		);
}

/**
 * What the pinned builds link to (releases.lock.json) and Ubuntu has: GitHub's image carries them all
 * today, for the browsers of its own, and says so nowhere. From 24.04 some names end in `t64`; apt
 * takes them as patterns.
 */
const BROWSER_LIBRARIES = [
	'^libasound2(t64)?$',
	'^libatk1[.]0-0(t64)?$',
	'^libatk-bridge2[.]0-0(t64)?$',
	'^libatspi2[.]0-0(t64)?$',
	'^libcups2(t64)?$',
	'^libgtk-3-0(t64)?$',
	'libnspr4',
	'libnss3',
	'libxcomposite1',
	'libxcursor1',
	'libxdamage1',
	'libxi6',
	'libxkbcommon0',
	'libxtst6'
];

/**
 * What a Linux runner needs for desktop browsers, the oldest included, once the apt lists are fresh.
 * `run` runs a command (a stand-in's in tests).
 */
export function linuxPackages(target: Pick<Target, 'id' | 'kind'>, run: typeof sh = sh) {
	// The virtual screen; the last D-Bus GLib for Firefox 115; FFmpeg's decoders, through which
	// Firefox plays H.264.
	const codec = run('apt-cache', ['search', '--names-only', '^libavcodec[0-9]+$'])
		.split('\n')[0]
		?.split(' ')[0];
	// Without them Firefox says that it cannot play the lessons, and what needs one to play would be skipped
	// in a green job (suite/visit.ts `cannotPlay`). The width sweeps alone play none.
	if (!codec) {
		const missing = "No FFmpeg package (libavcodec and its number) in Ubuntu's sources, through which Firefox plays the lessons";
		if (target.kind !== 'sweep') throw Error(missing);
		console.warn(`${missing}: ${target.id} goes on without it, for it plays no lesson`);
	}
	// What the image has stays as it is.
	run(
		'apt-get',
		[
			'install',
			'-y',
			'--no-upgrade',
			'-qq',
			'xvfb',
			'libdbus-glib-1-2',
			...(codec ? [codec] : []),
			...BROWSER_LIBRARIES
		],
		{ root: true, env: { DEBIAN_FRONTEND: 'noninteractive' } }
	);
	// Ubuntu forbids the sandbox of browsers it did not install.
	try {
		run('sysctl', ['-w', 'kernel.apparmor_restrict_unprivileged_userns=0'], { root: true });
	} catch {
		// Older Ubuntu has no such setting, and no such restriction.
	}
}

/** A maker's apt repository, added once. Returns its source file, for `aptUpdate`. */
function aptRepository(name: string, key: string, repository: string): string {
	const keyring = `/usr/share/keyrings/${name}.gpg`;
	if (!existsSync(keyring)) {
		const folder = mkdtempSync(join(tmpdir(), 'ci-key-'));
		try {
			sh('curl', ['-fsSL', '--retry', '3', key, '-o', join(folder, 'key')]);
			let file = join(folder, 'key');
			// Some makers publish an armoured key, apt wants a binary keyring.
			if (readFileSync(file).includes('BEGIN PGP')) {
				sh('gpg', ['--dearmor', '-o', join(folder, 'keyring.gpg'), file]);
				file = join(folder, 'keyring.gpg');
			}
			sh('install', ['-m', '644', file, keyring], { root: true });
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	}
	const list = `/etc/apt/sources.list.d/${name}.list`;
	sh('tee', [list], {
		root: true,
		input: `deb [arch=amd64 signed-by=${keyring}] ${repository}\n`
	});
	return list;
}

/** Brave, Vivaldi and Opera from their makers' repositories, as their users get them. */
export const OTHER = {
	brave: {
		key: 'https://brave-browser-apt-release.s3.brave.com/brave-browser-archive-keyring.gpg',
		repository: 'https://brave-browser-apt-release.s3.brave.com/ stable main',
		package: 'brave-browser',
		binary: '/usr/bin/brave-browser'
	},
	vivaldi: {
		key: 'https://repo.vivaldi.com/archive/linux_signing_key.pub',
		repository: 'https://repo.vivaldi.com/archive/deb/ stable main',
		package: 'vivaldi-stable',
		binary: '/usr/bin/vivaldi-stable'
	},
	opera: {
		key: 'https://deb.opera.com/archive.key',
		repository: 'https://deb.opera.com/opera-stable/ stable non-free',
		package: 'opera-stable',
		binary: '/usr/bin/opera'
	}
} as const;

/** The first version number in a browser's `--version`. */
function versionIn(text: string): string | undefined {
	return text.match(/\d+(?:\.\d+)+/)?.[0];
}

/** The Chromium a browser is built on, as it tells DevTools (its own version names no engine). */
function engineIn(versionJson: {
	Browser?: string;
	'User-Agent'?: string;
}): number | undefined {
	for (const text of [versionJson['User-Agent'], versionJson.Browser]) {
		const major = text?.match(/(?:Chrome|Chromium)\/(\d+)/)?.[1];
		if (major) return Number(major);
	}
	return undefined;
}

/** Starts a Chromium browser alone for a moment and asks DevTools which engine it is. */
async function engineOf(binary: string): Promise<number> {
	const started = !process.env.DISPLAY;
	await ensureScreen();
	const profile = mkdtempSync(join(tmpdir(), 'ci-engine-'));
	// On the virtual screen, as the checks run it: Opera has no headless mode.
	const child = spawn(
		binary,
		[
			'--no-sandbox',
			'--no-first-run',
			'--no-default-browser-check',
			`--user-data-dir=${profile}`,
			'--remote-debugging-port=0',
			'about:blank'
		],
		{ stdio: 'ignore' }
	);
	try {
		for (let i = 0; i < 90; i++) {
			await delay(1000);
			const file = join(profile, 'DevToolsActivePort');
			if (!existsSync(file)) continue;
			const port = readFileSync(file, 'utf8').split('\n')[0];
			try {
				const engine = engineIn(
					await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()
				);
				if (engine) return engine;
			} catch {
				// Not answering yet.
			}
		}
		throw Error(`${binary} never told DevTools its engine`);
	} finally {
		const list = await listProcesses();
		// Only while it runs: an ended child's pid may be anyone's now. What it started, by the profile.
		if (child.exitCode === null && child.signalCode === null) killTree(processAt(child.pid, list), ownChild, list);
		for (const leftover of processesWith(profile, list)) killTree(leftover, holding(profile), list);
		// The probe's own screen: each configuration's process starts the one it films.
		if (started) stopScreen();
		rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
	}
}

async function other(browser: keyof typeof OTHER, cacheDir: string): Promise<Installed> {
	const spec = OTHER[browser];
	const list = aptRepository(browser, spec.key, spec.repository);
	// Opera's package asks whether to add its repository again: it is there already.
	if (browser === 'opera')
		sh('debconf-set-selections', [], {
			root: true,
			input: 'opera-stable opera-stable/add-deb-source boolean false\n'
		});
	aptUpdate(list);
	// Opera reads GNOME's desktop settings as it starts and aborts where their schemas are missing.
	sh('apt-get', ['install', '-y', '-qq', spec.package, 'gsettings-desktop-schemas'], {
		root: true,
		env: { DEBIAN_FRONTEND: 'noninteractive' }
	});
	const version = versionIn(sh(spec.binary, ['--version']));
	const major = await engineOf(spec.binary);
	// The chromedriver of the engine's milestone, pinned with its hash: a milestone not in the lockfile
	// fails here, and the weekly job pins the new one.
	const pinned = resolveChromedriver(readLock(), major);
	const driver = await installArtifact(pinned, cacheDir);
	console.log(
		`${browser} ${version} on Chromium ${major}, chromedriver ${'buildId' in pinned ? pinned.buildId : pinned.url}`
	);
	return {
		binary: spec.binary,
		driver,
		version,
		basedOn: `Chromium ${major}`,
		major
	};
}

/** Where each system keeps Edge Beta once installed. */
const EDGE_BETA: Record<System, string> = {
	linux: '/usr/bin/microsoft-edge-beta',
	darwin: '/Applications/Microsoft Edge Beta.app/Contents/MacOS/Microsoft Edge Beta',
	win32: 'C:\\Program Files (x86)\\Microsoft\\Edge Beta\\Application\\msedge.exe'
};

function binaryVersion(binary: string): string | undefined {
	if (process.platform === 'win32')
		return sh('powershell', [
			'-NoProfile',
			'-Command',
			// No command of a module: powershell.ts says why.
			`[Diagnostics.FileVersionInfo]::GetVersionInfo('${binary}').ProductVersion`
		]).trim();
	return versionIn(sh(binary, ['--version']));
}

/** Edge Beta, which no runner image carries, and the version of msedgedriver it needs. */
function edgeBeta(system: boolean): Installed {
	const binary = EDGE_BETA[process.platform as System];
	if (!existsSync(binary)) {
		if (!system) throw Error(`Edge Beta is not installed at ${binary}`);
		if (process.platform === 'linux') {
			aptUpdate(
				aptRepository(
					'microsoft-edge',
					'https://packages.microsoft.com/keys/microsoft.asc',
					'https://packages.microsoft.com/repos/edge stable main'
				)
			);
			sh('apt-get', ['install', '-y', '-qq', 'microsoft-edge-beta'], {
				root: true,
				env: { DEBIAN_FRONTEND: 'noninteractive' }
			});
		} else if (process.platform === 'darwin')
			sh('brew', ['install', '--cask', 'microsoft-edge@beta']);
		else
			sh('winget', [
				'install',
				'--id',
				'Microsoft.Edge.Beta',
				'-e',
				'--silent',
				'--accept-source-agreements',
				'--accept-package-agreements'
			]);
	}
	const version = binaryVersion(binary);
	return { binary, version, driverVersion: version };
}

export async function provision(
	target: Target,
	{ cacheDir, system = false }: ProvisionOptions
): Promise<Installed> {
	if (target.kind === 'ios' || target.kind === 'android')
		throw Error(`${target.id} is not a desktop target`);
	if (system && process.platform === 'linux') {
		aptUpdate();
		linuxPackages(target);
	}
	let installed: Installed = {};
	if (target.kind === 'old') {
		if (target.browser === 'safari')
			throw new Unsupported('Old Safari releases are out of scope (they need a bare-metal Mac)');
		const release = resolveRelease(readLock(), target.browser as OldBrowser, target.old);
		if ('image' in release) {
			sh('docker', ['pull', release.image]);
			installed = { image: release.image, version: release.version, major: target.old };
		} else
			installed = {
				binary: await installArtifact(release.browser, cacheDir),
				driver: await installArtifact(release.driver, cacheDir),
				version: release.version,
				major: target.old
			};
	} else if (target.kind === 'other') installed = await other(target.browser, cacheDir);
	else if (target.kind === 'desktop' && target.channel === 'beta' && target.browser === 'msedge')
		installed = edgeBeta(system);
	if (system && process.platform === 'win32')
		Object.assign(
			installed,
			await windowsScreen(target.kind === 'desktop' ? target.scale : 1, cacheDir)
		);
	if (system && isHostedWindows()) await clearDesktop({ x: 0, y: 0, ...(installed.screen ?? (await readDisplay()).current) });
	// A Mac's display, set to a mode that holds the suite's windows; none does, and the target fails here (macDisplay.ts).
	if (system && process.platform === 'darwin') installed.screen = await macScreen(target.id);
	if (system) {
		writePolicies(
			policySteps(
				process.platform as System,
				target.browser === 'firefox' && installed.binary ? [installed.binary] : []
			)
		);
		if (target.browser === 'safari') sh('safaridriver', ['--enable'], { root: true });
	}
	return installed;
}
