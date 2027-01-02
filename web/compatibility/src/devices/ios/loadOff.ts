// Load taken off a hosted Mac before the browser's first page: the services of the simulator that no test of a web
// page needs are switched off before it first boots, and the machine is let settle. A Mac of GitHub's has 3 cores and
// 7 GB. A fresh iOS 27.0 simulator starts every widget and some 230 processes at once: the load went to 900, the files
// of its system no longer fitted into memory and were read again and again, and an hour later the Mac still gave no
// answer to `ps` (runs 52899120316 and 52910089636); stopping the services after the boot came too late. An iOS 26.5
// one ran 291, and GitHub lost 6 of 24 such jobs.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { cpus, freemem, loadavg } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseVersion } from './versions.ts';

/**
 * Services of the simulator's own that no page test needs, by their launchd label: Siri and its suggestions, photos' and media's analysis, News, widgets and their timelines,
 * on-device learning (Biome, Duet, knowledge), Health, Wallet, the App Store's agents, Tips,
 * Weather, Stocks, Home, Shortcuts' indexing. Never search's, the wallpaper's, Safari's, WebKit's, the
 * screen's, the keyboard's, XCTest's, the network's or the system's own.
 */
export const NOT_NEEDED = new RegExp(
	[
		'photoanalysis', 'mediaanalysis', 'newsd', '\\.news\\b',
		'assistant', 'siri', 'chronod', 'widget', 'suggestd', 'parsec', 'duetexpert', 'coreduet', 'knowledge', 'biomed\\b', 'biomesyncd',
		'health', 'routined', 'intelligence', 'proactive', 'feedbackd', 'appstore', 'tipsd', 'weather',
		'stocks', 'homed', 'voiceshortcuts', 'shortcuts', 'avatar', 'translationd', 'passd\\b', 'financed', 'liveactivities',
		'textunderstanding', 'inputanalytics', 'contextstore', 'familycircle', 'amsengagement', 'itunescloud'
	].join('|'),
	'i'
);

/** The releases whose simulator is more than a hosted Mac can carry. */
export function heavy(version: string) {
	const { major, minor } = parseVersion(version);
	return major > 26 || (major === 26 && minor >= 5);
}

/** What must never be stopped, whatever its label also says. */
// Search stays (Settings' own search finds its pages, ui.ts `throughSearch`), and the Home Screen's
// wallpaper and posters, which installing a web app goes through. Without assistantd the search leaks memory.
const KEEP = /assistantd|spotlight|search|posterboard|wallpaper|biometric|webkit|safari|backboard|springboard|frontboard|runningboard|xctest|testmanager|keyboard|uikit|pasteboard|cfprefs|lsd\b|installd|containermanager|security|trust|nsurlsession|networkd|configd|mdnsresponder|launchd|logd|notifyd|accessibility|ax\w*server/i;

/** The labels that `NOT_NEEDED` names and `KEEP` does not. */
const notNeeded = (labels: readonly string[]) => labels.filter((label) => NOT_NEEDED.test(label) && !KEEP.test(label));

/**
 * Switches the services `notNeeded` names off for a simulator that has not booted yet: its launchd reads this file as
 * it starts, and keeps it through every later boot (iOS 18.5 and newer). Told in one line.
 */
export function switchOff(udid: string, runtimeRoot: string, folder = `/private/var/tmp/com.apple.CoreSimulator.SimDevice.${udid}`): string {
	const store = join(folder, 'disabled.plist');
	if (existsSync(store)) return 'What no page test needs stays switched off';
	const services = readdirSync(join(runtimeRoot, 'System/Library/LaunchDaemons')).map((file) => file.replace(/\.plist$/, ''));
	const labels = notNeeded(services);
	mkdirSync(folder, { recursive: true, mode: 0o700 });
	writeFileSync(store, `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>${labels.map((label) => `<key>${label}</key><true/>`).join('')}</dict></plist>\n`);
	return `Switched off before the first boot, as no page test needs them: ${labels.length} of ${services.length} services (${labels.join(', ')})`;
}

/** The machine now: its 1-minute load, its cores and its free memory in GB. */
export interface Load {
	load: number;
	cores: number;
	freeGb: number;
}

export const machineLoad = (): Load => ({ load: loadavg()[0], cores: cpus().length, freeGb: freemem() / 1024 ** 3 });

/** Settled: the 1-minute load at most twice the cores. */
export const settled = (l: Load) => l.load <= 2 * l.cores;

/**
 * Waits until the machine has settled (`settled`), `ms` at most, looking every `step`; what it saw, said
 * in one line: the load and free memory at the start and at the end, and how long it took.
 */
export async function settle(read: () => Load = machineLoad, ms = 8 * 60_000, step = 10_000): Promise<string> {
	const begun = Date.now();
	const first = read();
	let now = first;
	while (!settled(now) && Date.now() - begun < ms) {
		await delay(step);
		now = read();
	}
	const took = ((Date.now() - begun) / 60_000).toFixed(1);
	const at = (l: Load) => `load ${l.load.toFixed(0)} on ${l.cores} cores, ${l.freeGb.toFixed(2)} GB free`;
	return `${settled(now) ? 'settled' : 'not settled'} after ${took} min: from ${at(first)} to ${at(now)}`;
}

/** Where provisioning leaves what it took off, for the device's start notes (another process) to say. */
export const loadOffFile = (targetId: string, results = process.env.MYBICOCCA_RESULTS ?? 'results') => join(resolve(results), targetId, 'load-off.txt');

/** What was taken off, one line each, for the report; written again at each boot. */
export function writeLoadOff(targetId: string, lines: readonly string[], results?: string) {
	const file = loadOffFile(targetId, results);
	mkdirSync(join(file, '..'), { recursive: true });
	writeFileSync(file, lines.join('\n') + '\n');
}

/** The lines `writeLoadOff` left, none where it wrote none. */
export function readLoadOff(targetId: string, results?: string): string[] {
	const file = loadOffFile(targetId, results);
	return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : [];
}

/**
 * The simulators other than `udid` that still have processes on the machine, from `ps -axo command=`: their
 * device folders (CoreSimulator/Devices/<udid>/) in the processes' paths. A simulator shut down and deleted
 * a moment before still had them when the next one booted (CI run 52009910120, the probe's second simulator).
 */
export function foreignSimulators(ps: string, udid: string): string[] {
	const found = new Set<string>();
	for (const m of ps.matchAll(/CoreSimulator\/Devices\/([0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12})\//gi))
		if (m[1].toUpperCase() !== udid.toUpperCase()) found.add(m[1].toUpperCase());
	return [...found];
}

/**
 * Before a simulator boots: until no other simulator has processes left and the machine has settled
 * (`settled`), `ms` at most: the 1-minute load falls by a factor e a minute at best, so from 170 to
 * twice 3 cores takes 3.3 minutes on an idle Mac. What it saw, in one line. Never throws: the boot goes on.
 */
export async function beforeBoot(udid: string, ps: () => Promise<string>, read: () => Load = machineLoad, ms = 5 * 60_000, step = 5_000): Promise<string> {
	const begun = Date.now();
	let others: string[] | undefined;
	let now: Load;
	for (;;) {
		// Not listed is not none: said as such, and waited out like a simulator still there.
		others = await ps().then(
			(text) => foreignSimulators(text, udid),
			() => undefined
		);
		now = read();
		if ((others?.length === 0 && settled(now)) || Date.now() - begun >= ms) break;
		await delay(step);
	}
	const took = ((Date.now() - begun) / 60_000).toFixed(1);
	const left =
		others === undefined
			? 'the other simulators could not be listed'
			: others.length
				? `${others.length} other simulator${others.length === 1 ? '' : 's'} still running`
				: 'no other simulator left';
	return `Before the boot, after ${took} min: ${left}, load ${now.load.toFixed(0)} on ${now.cores} cores, ${now.freeGb.toFixed(2)} GB free${others?.length === 0 && settled(now) ? '' : ': booted all the same'}`;
}
