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
import type { Target } from '../../config/schema.ts';
import { Unsupported } from '../device.ts';
import { policySteps, writePolicies, type System } from './policies.ts';
import { ensureScreen, killTree, stopScreen } from './processes.ts';
import {
	installArtifact,
	readLock,
	resolveChromedriver,
	resolveRelease,
	type LockBrowser
} from './releases.ts';

/** What provisioning put on the machine for `launch`. Plain JSON: the CLI passes it to each process. */
export interface Installed {
	/** The browser to start; absent: the system's own. */
	binary?: string;
	/** Its driver; absent: the runner's, or one WebdriverIO fetches. */
	driver?: string;
	/** The driver version to fetch for a browser that has no driver binary here (Edge Beta). */
	driverVersion?: string;
	/** A Selenium image that carries the browser and its driver (Edge 104–119). */
	image?: string;
	/** The browser's own version, when known before it starts. */
	version?: string;
	/** For Brave, Vivaldi and Opera: `Chromium 138`. */
	basedOn?: string;
	/** The engine's major version, when known before the start. */
	major?: number;
	/** The screen resolution provisioning set (Windows runners start at 1024×768); `launch` checks it. */
	screen?: { width: number; height: number };
}

/** The resolution Windows runners are set to: room for a 1280×800 window at 150%. */
/** The resolution Windows runners are set to: room for the largest scaled window, 1280×800 at 150%. */
export const WINDOWS_SCREEN = { width: 2560, height: 1440 };

/**
 * A PowerShell script that reads the primary display's resolution (`WxH`), and first sets it when a
 * size is given: user32's ChangeDisplaySettingsEx through P/Invoke, which client Windows has too
 * (Set-DisplayResolution is Windows Server's alone, and windows-11-arm is a client system).
 */
export function displayScript(size?: { width: number; height: number }): string {
	return `$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class CiDisplay {
	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
	public struct DEVMODE {
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
		public short dmSpecVersion; public short dmDriverVersion; public short dmSize; public short dmDriverExtra;
		public int dmFields; public int dmPositionX; public int dmPositionY;
		public int dmDisplayOrientation; public int dmDisplayFixedOutput;
		public short dmColor; public short dmDuplex; public short dmYResolution; public short dmTTOption; public short dmCollate;
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
		public short dmLogPixels; public int dmBitsPerPel; public int dmPelsWidth; public int dmPelsHeight;
		public int dmDisplayFlags; public int dmDisplayFrequency; public int dmICMMethod; public int dmICMIntent;
		public int dmMediaType; public int dmDitherType; public int dmReserved1; public int dmReserved2;
		public int dmPanningWidth; public int dmPanningHeight;
	}
	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	public static extern bool EnumDisplaySettings(string device, int mode, ref DEVMODE dm);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	public static extern int ChangeDisplaySettingsEx(string device, ref DEVMODE dm, IntPtr hwnd, int flags, IntPtr param);
}
"@
function Read-CiDisplay {
	$dm = New-Object CiDisplay+DEVMODE
	$dm.dmSize = [Runtime.InteropServices.Marshal]::SizeOf($dm)
	if (-not [CiDisplay]::EnumDisplaySettings([NullString]::Value, -1, [ref]$dm)) { throw 'EnumDisplaySettings failed' }
	return $dm
}
${
	size
		? `$dm = Read-CiDisplay
$dm.dmPelsWidth = ${size.width}
$dm.dmPelsHeight = ${size.height}
# DM_PELSWIDTH | DM_PELSHEIGHT; CDS_UPDATEREGISTRY | CDS_GLOBAL
$dm.dmFields = 0x80000 -bor 0x100000
$result = [CiDisplay]::ChangeDisplaySettingsEx([NullString]::Value, [ref]$dm, [IntPtr]::Zero, 0x1 -bor 0x8, [IntPtr]::Zero)
if ($result -ne 0) { throw "ChangeDisplaySettingsEx returned $result" }
`
		: ''
}$now = Read-CiDisplay
"$($now.dmPelsWidth)x$($now.dmPelsHeight)"`;
}

/** The `WxH` a display script printed. */
export function parseDisplay(out: string): { width: number; height: number } | undefined {
	const m = out.trim().match(/(\d+)x(\d+)\s*$/);
	return m ? { width: Number(m[1]), height: Number(m[2]) } : undefined;
}

/**
 * Sets a Windows runner's screen resolution (the hosted images start at 1024×768) and reads it
 * back: a runner where it does not take fails provisioning.
 */
function windowsScreen(): Installed['screen'] {
	const wanted = WINDOWS_SCREEN;
	const out = sh('powershell', [
		'-NoProfile',
		'-NonInteractive',
		'-Command',
		displayScript(wanted)
	]);
	const now = parseDisplay(out);
	if (!now || now.width !== wanted.width || now.height !== wanted.height)
		throw Error(`The screen is ${out.trim()}, not the ${wanted.width}x${wanted.height} asked for`);
	return wanted;
}

export interface ProvisionOptions {
	/** Where browsers and drivers are kept between runs (the CI cache). */
	cacheDir: string;
	/** Changes the machine: packages, policies, settings. Only on CI runners. */
	system?: boolean;
}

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

/** What a Linux runner needs for desktop browsers, the oldest included. */
function linuxPackages() {
	sh('apt-get', ['update', '-qq'], { root: true });
	// The virtual screen; the last D-Bus GLib for Firefox 115; FFmpeg's decoders, through which
	// Firefox plays H.264.
	const codec = sh('apt-cache', ['search', '--names-only', '^libavcodec[0-9]+$'])
		.split('\n')[0]
		?.split(' ')[0];
	sh('apt-get', ['install', '-y', '-qq', 'xvfb', 'libdbus-glib-1-2', ...(codec ? [codec] : [])], {
		root: true,
		env: { DEBIAN_FRONTEND: 'noninteractive' }
	});
	// Ubuntu forbids the sandbox of browsers it did not install.
	try {
		sh('sysctl', ['-w', 'kernel.apparmor_restrict_unprivileged_userns=0'], { root: true });
	} catch {
		// Older Ubuntu has no such setting, and no such restriction.
	}
}

/** A maker's apt repository, added once. */
function aptRepository(name: string, key: string, repository: string) {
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
	sh('tee', [`/etc/apt/sources.list.d/${name}.list`], {
		root: true,
		input: `deb [arch=amd64 signed-by=${keyring}] ${repository}\n`
	});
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
export function versionIn(text: string): string | undefined {
	return text.match(/\d+(?:\.\d+)+/)?.[0];
}

/** The Chromium a browser is built on, as it tells DevTools (its own version names no engine). */
export function engineIn(versionJson: {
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
		killTree(child.pid);
		// The probe's own screen: each configuration's process starts the one it films.
		if (started) stopScreen();
		rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
	}
}

async function other(browser: keyof typeof OTHER, cacheDir: string): Promise<Installed> {
	const spec = OTHER[browser];
	aptRepository(browser, spec.key, spec.repository);
	// Opera's package asks whether to add its repository again: it is there already.
	if (browser === 'opera')
		sh('debconf-set-selections', [], {
			root: true,
			input: 'opera-stable opera-stable/add-deb-source boolean false\n'
		});
	sh('apt-get', ['update', '-qq'], { root: true });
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
export const EDGE_BETA: Record<System, string> = {
	linux: '/usr/bin/microsoft-edge-beta',
	darwin: '/Applications/Microsoft Edge Beta.app/Contents/MacOS/Microsoft Edge Beta',
	win32: 'C:\\Program Files (x86)\\Microsoft\\Edge Beta\\Application\\msedge.exe'
};

function binaryVersion(binary: string): string | undefined {
	if (process.platform === 'win32')
		return sh('powershell', [
			'-NoProfile',
			'-Command',
			`(Get-Item '${binary}').VersionInfo.ProductVersion`
		]).trim();
	return versionIn(sh(binary, ['--version']));
}

/** Edge Beta, which no runner image carries, and the version of msedgedriver it needs. */
function edgeBeta(system: boolean): Installed {
	const binary = EDGE_BETA[process.platform as System];
	if (!existsSync(binary)) {
		if (!system) throw Error(`Edge Beta is not installed at ${binary}`);
		if (process.platform === 'linux') {
			aptRepository(
				'microsoft-edge',
				'https://packages.microsoft.com/keys/microsoft.asc',
				'https://packages.microsoft.com/repos/edge stable main'
			);
			sh('apt-get', ['update', '-qq'], { root: true });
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
	if (system && process.platform === 'linux') linuxPackages();
	let installed: Installed = {};
	if (target.kind === 'old') {
		if (target.browser === 'safari')
			throw new Unsupported('Old Safari releases are out of scope (they need a bare-metal Mac)');
		const release = resolveRelease(readLock(), target.browser as LockBrowser, target.old);
		if (release.image) {
			sh('docker', ['pull', '-q', release.image]);
			installed = { image: release.image, version: release.version, major: target.old };
		} else
			installed = {
				binary: await installArtifact(release.browser!, cacheDir),
				driver: await installArtifact(release.driver!, cacheDir),
				version: release.version,
				major: target.old
			};
	} else if (target.kind === 'other') installed = await other(target.browser, cacheDir);
	else if (target.kind === 'desktop' && target.channel === 'beta' && target.browser === 'msedge')
		installed = edgeBeta(system);
	else if (target.kind === 'desktop' && target.channel === 'technology-preview') {
		if (target.browser !== 'safari') throw new Unsupported('Only Safari has a Technology Preview');
		if (!existsSync('/Applications/Safari Technology Preview.app')) {
			if (!system) throw Error('Safari Technology Preview is not installed');
			sh('brew', ['install', '--cask', 'safari-technology-preview']);
		}
	}
	if (system && process.platform === 'win32') installed.screen = windowsScreen();
	if (system) {
		writePolicies(
			policySteps(
				process.platform as System,
				target.browser === 'firefox' && installed.binary ? [installed.binary] : []
			)
		);
		if (target.browser === 'safari') {
			sh('safaridriver', ['--enable'], { root: true });
			if (target.kind === 'desktop' && target.channel === 'technology-preview')
				sh(
					'/Applications/Safari Technology Preview.app/Contents/MacOS/safaridriver',
					['--enable'],
					{ root: true }
				);
		}
	}
	return installed;
}
