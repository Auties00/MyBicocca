// A display for hosted Windows runners that holds every configuration. Their Hyper-V display offers
// 1920×1080 at most, which holds a target at 100% with little to spare and none at 125% or 150%
// (display.ts screenNeeds). The Virtual Display Driver, a signed IddCx driver, adds a display
// offering the modes its settings list; an experiment on hosted windows-2025 and windows-11-arm
// runners found the steps below to work there, and these not to: making the virtual display
// primary while the Hyper-V one stays attached or is detached in the same change (the change fails,
// -5 or -2), and `DisplaySwitch /external` (it keeps the Hyper-V display). Windows also picks a
// scaling of its own for a new display (125% at 2560×1600), so the target's is always set.
//
// Changes the machine: provision.ts calls it only with `system: true`, on CI runners, and only for a
// target the hosted display does not serve (display.ts needsVirtual: a scaled one, or one no mode holds).
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { downloadPinned } from '../../download.ts';
import { messageOf } from '../../errors.ts';
import {
	adaptersText,
	changeMeaning,
	chooseMode,
	FRAME,
	notSole,
	readVirtual,
	scalePercent,
	scaleStep,
	screenNeed,
	screenNeeds,
	sizesText,
	sizeText,
	TASKBAR,
	unheld,
	virtualModes,
	virtualSettings,
	WINDOW,
	type Size,
	type VirtualState
} from './display.ts';
import { VIRTUAL_DISPLAY, type WindowsArch, type WindowsPin } from './pins.ts';

/** The driver could not be given to Windows, or its display never came: the hosted display is used. */
export class NoVirtualDisplay extends Error {
	override name = 'NoVirtualDisplay';
}

/** Where the driver reads its settings, as it starts. */
const SETTINGS = 'C:\\VirtualDisplayDriver\\vdd_settings.xml';
const HARDWARE_ID = 'Root\\MttVDD';
/** The Display device class. */
const DISPLAY_CLASS = '4D36E968-E325-11CE-BFC1-08002BE10318';

/** How long the display may take to appear once its driver is installed (it was there within 15 s). */
const APPEAR_MS = 90_000;
/** How long Windows may take to settle after a change of displays, mode or scaling. */
const SETTLE_MS = 30_000;

const quoted = (text: string) => `'${text.replaceAll("'", "''")}'`;

function powershell(script: string): string {
	const done = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
		encoding: 'utf8'
	});
	if (done.error) throw done.error;
	if (done.status !== 0)
		throw Error(`PowerShell (${done.status}): ${(done.stderr || done.stdout).trim().slice(-800)}`);
	return done.stdout;
}

/** The machine's own architecture: a process may run emulated (x64 on ARM64) and see another. */
function nativeArch(): WindowsArch {
	const done = spawnSync(
		'reg',
		[
			'query',
			'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment',
			'/v',
			'PROCESSOR_ARCHITECTURE'
		],
		{ encoding: 'utf8' }
	);
	const value = done.stdout?.match(/PROCESSOR_ARCHITECTURE\s+REG_SZ\s+(\S+)/)?.[1];
	if (value === 'AMD64') return 'x64';
	if (value === 'ARM64') return 'ARM64';
	throw new NoVirtualDisplay(
		`the machine's architecture is ${value ?? 'unknown'}, for which no driver is pinned`
	);
}

/**
 * A pinned archive, downloaded (or found in the cache with its hash) and unpacked afresh. Expand-
 * Archive rather than `tar`: Git Bash's GNU tar comes first on the runner's PATH and reads no zip.
 */
async function unpacked(pin: WindowsPin, cacheDir: string): Promise<string> {
	const folder = join(cacheDir, 'pinned', pin.sha256.slice(0, 16));
	const archive = await downloadPinned(pin.url, pin.sha256, join(folder, 'archive.zip'));
	const files = join(folder, 'files');
	rmSync(files, { recursive: true, force: true });
	powershell(
		`Expand-Archive -LiteralPath ${quoted(archive)} -DestinationPath ${quoted(files)} -Force`
	);
	return files;
}

/** Whether a failure is a pinned file whose hash is not the pinned one: never worked around. */
const mismatch = (error: unknown) =>
	/SHA-256 [0-9a-f]+, but [0-9a-f]+ is pinned/i.test(messageOf(error));

/** Runs nefcon, logging what it said; its exit code, for the reasons of a display that never came. */
function nefcon(exe: string, args: string[]): string {
	const done = spawnSync(exe, args, { encoding: 'utf8' });
	const said = `${done.stdout ?? ''}${done.stderr ?? ''}`
		.trim()
		.split(/\r?\n/)
		.slice(-3)
		.join(' / ');
	const result = done.error ? done.error.message : `exit ${done.status}`;
	console.log(`nefconc ${args[0]}: ${result}${said ? ` (${said})` : ''}`);
	return `${args[0]} ${result}`;
}

/**
 * Downloads the driver, writes its settings with `modes` as its only resolutions (before it starts,
 * when it reads them), trusts the certificates its catalogue is signed with, and installs it on a
 * device node of its own. Returns nefcon and what each of its steps returned.
 */
async function install(modes: readonly Size[], cacheDir: string) {
	const arch = nativeArch();
	const tool = join(await unpacked(VIRTUAL_DISPLAY.nefcon, cacheDir), arch, 'nefconc.exe');
	const driver = await unpacked(VIRTUAL_DISPLAY.driver[arch], cacheDir);
	const { url, sha256 } = VIRTUAL_DISPLAY.settings;
	const template = await downloadPinned(
		url,
		sha256,
		join(cacheDir, 'pinned', sha256.slice(0, 16), 'vdd_settings.xml')
	);
	mkdirSync('C:\\VirtualDisplayDriver', { recursive: true });
	writeFileSync(SETTINGS, virtualSettings(readFileSync(template, 'utf8'), modes));
	// The catalogue's signers, trusted as publishers: Windows then installs the driver without asking.
	const certificates = mkdtempSync(join(tmpdir(), 'ci-vdd-'));
	try {
		console.log(
			powershell(`$ErrorActionPreference = 'Stop'
$certs = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2Collection
$certs.Import([IO.File]::ReadAllBytes(${quoted(join(driver, 'MttVDD.cat'))}))
foreach ($c in $certs) {
	$f = Join-Path ${quoted(certificates)} "$($c.Thumbprint).cer"
	[IO.File]::WriteAllBytes($f, $c.Export('Cert'))
	Import-Certificate -FilePath $f -CertStoreLocation Cert:\\LocalMachine\\TrustedPublisher | Out-Null
	"Trusted $($c.Subject)"
}`).trim()
		);
	} finally {
		rmSync(certificates, { recursive: true, force: true });
	}
	const steps = [
		nefcon(tool, [
			'--create-device-node',
			'--hardware-id',
			HARDWARE_ID,
			'--class-name',
			'Display',
			'--class-guid',
			DISPLAY_CLASS
		]),
		nefcon(tool, ['--install-driver', '--inf-path', join(driver, 'MttVDD.inf')])
	];
	return { tool, steps };
}

/** Reads the displays until `done` holds, at most `ms`; the last reading either way. */
async function until(
	ms: number,
	done: (state: VirtualState) => boolean
): Promise<{ state: VirtualState; ok: boolean }> {
	const end = Date.now() + ms;
	for (;;) {
		const state = readVirtual();
		if (done(state)) return { state, ok: true };
		if (Date.now() > end) return { state, ok: false };
		await delay(2000);
	}
}

const same = (a: Size | undefined, b: Size) => a?.width === b.width && a.height === b.height;

/** The DPI Windows gives a monitor at a scaling in percent. */
const dpiAt = (percent: number) => Math.round((96 * percent) / 100);

/**
 * Installs the virtual display, makes it the desktop's only display, sets the smallest of its modes
 * that holds the target's windows at its scaling, and sets Windows' scaling to the target's, all
 * read back. A driver that cannot be installed, or whose display does not come and take over the
 * desktop, throws NoVirtualDisplay once the display is gone again; anything after fails provisioning.
 */
export async function virtualScreen(
	scale: number,
	cacheDir: string
): Promise<{ screen: Size; scaling: number }> {
	const percent = Math.round(scale * 100);
	const modes = virtualModes(scale);
	let tool: string | undefined;
	try {
		const installed = await install(modes, cacheDir);
		tool = installed.tool;
		const appeared = await until(
			APPEAR_MS,
			(s) => !!s.virtual && modes.every((m) => s.offered.some((o) => same(o, m)))
		);
		if (!appeared.ok)
			throw new NoVirtualDisplay(
				appeared.state.virtual
					? `the virtual display offers ${sizesText(appeared.state.offered)}, not ${sizesText(modes)}`
					: `no virtual display appeared within ${APPEAR_MS / 1000} s of installing its driver (nefconc ${installed.steps.join(', ')}); the adapters: ${adaptersText(appeared.state)}`
			);
		console.log(
			`The virtual display ${appeared.state.virtual} offers ${sizesText(appeared.state.offered)}; making it the only display`
		);
		// "PC screen only": the virtual display is the one Windows counts as internal.
		const switched = spawnSync('DisplaySwitch.exe', ['/internal']);
		if (switched.error)
			throw new NoVirtualDisplay(`DisplaySwitch failed: ${switched.error.message}`);
		const sole = await until(SETTLE_MS, (s) => !notSole(s));
		if (!sole.ok)
			throw new NoVirtualDisplay(
				`after DisplaySwitch /internal, ${notSole(sole.state)}; the adapters: ${adaptersText(sole.state)}`
			);
	} catch (error) {
		if (mismatch(error)) throw error;
		if (tool) await removeVirtual(tool);
		throw error instanceof NoVirtualDisplay
			? error
			: new NoVirtualDisplay(`the driver could not be installed: ${messageOf(error)}`);
	}

	// From here on the virtual display is the desktop's: a failure fails provisioning.
	let state = readVirtual();
	const allowed = { width: 0, height: Math.ceil(TASKBAR * scale) };
	const { mode, fits } = chooseMode(
		state.offered,
		screenNeed(screenNeeds(WINDOW, FRAME, scale, allowed))
	);
	if (!fits)
		throw Error(
			`The virtual display offers ${sizesText(state.offered)}, none holding the target at ${percent}%`
		);
	if (!same(state.current, mode)) {
		state = readVirtual({ mode });
		if (state.set !== 0)
			throw Error(
				`Setting the virtual display to ${sizeText(mode)} failed: ChangeDisplaySettingsEx returned ${state.set} (${changeMeaning(state.set ?? NaN)}); it offers ${sizesText(state.offered)}`
			);
		state = (await until(SETTLE_MS, (s) => same(s.current, mode))).state;
		if (!same(state.current, mode))
			throw Error(
				`The virtual display is ${state.current ? sizeText(state.current) : 'off'} after setting ${sizeText(mode)}`
			);
	}

	// Windows' scaling, relative to the one it recommends for the mode: set after the mode.
	const range = state.scale;
	if (!range)
		throw Error(`Windows gives no scaling for the virtual display: ${adaptersText(state)}`);
	const step = scaleStep(percent, range);
	state = readVirtual({ scale: step });
	if (state.scaled !== 0)
		throw Error(
			`Setting Windows' scaling to ${percent}% (step ${step}, of ${range.min} to ${range.max}, now ${scalePercent(range)}%) failed: DisplayConfigSetDeviceInfo returned ${state.scaled}`
		);
	const dpi = dpiAt(percent);
	await until(SETTLE_MS, (s) => s.dpi === dpi && !!s.scale && scalePercent(s.scale) === percent);
	// The taskbar grows with the scaling, a moment after it.
	await delay(2000);
	state = readVirtual();
	const problems = [
		...(same(state.current, mode)
			? []
			: [
					`the display is ${state.current ? sizeText(state.current) : 'off'}, not ${sizeText(mode)}`
				]),
		...(state.dpi === dpi ? [] : [`the monitor is at ${state.dpi} dpi, not ${dpi}`]),
		...(state.scale && scalePercent(state.scale) === percent
			? []
			: [
					`Windows reports ${state.scale ? `${scalePercent(state.scale)}%` : 'no scaling'}, not ${percent}%`
				]),
		...(notSole(state) ? [notSole(state)!] : [])
	];
	if (problems.length)
		throw Error(
			`After setting ${sizeText(mode)} at ${percent}%: ${problems.join('; ')}; the adapters: ${adaptersText(state)}`
		);

	const work = state.work ?? mode;
	const reserved = {
		width: Math.max(0, mode.width - work.width),
		height: Math.max(0, mode.height - work.height)
	};
	const needs = screenNeeds(WINDOW, FRAME, scale, reserved);
	const missing = unheld(needs, mode);
	console.log(
		`The virtual display is at ${sizeText(mode)} and Windows at ${percent}% (${dpi} dpi), the taskbar keeping ${sizeText(reserved)}; with ${sizeText(FRAME)} allowed for the browser's frame and bars, ${needs.map((n) => `${n.what} takes ${sizeText(n.size)}`).join(', ')}${
			missing.length
				? `: it cannot hold ${missing.join(' and ')} (the configuration fails at start)`
				: ''
		}`
	);
	return { screen: mode, scaling: scale };
}

/**
 * Takes a virtual display that did not take over the desktop away again, and fails unless it is gone
 * from the desktop: films grab the whole desktop, and windows could open on it.
 */
async function removeVirtual(tool: string) {
	nefcon(tool, [
		'--remove-device-node',
		'--hardware-id',
		HARDWARE_ID,
		'--class-guid',
		DISPLAY_CLASS
	]);
	const { state, ok } = await until(
		SETTLE_MS,
		(s) => !s.adapters.some((a) => a.name === s.virtual && a.flags & 0x1)
	);
	if (!ok)
		throw Error(
			`The virtual display, which did not take over the desktop, is still part of it once removed: ${adaptersText(state)}`
		);
}
