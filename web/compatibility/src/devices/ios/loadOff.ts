// Load taken off a hosted Mac before the browser's first page: the services of a freshly booted
// simulator that no test of a web page needs are stopped, and the machine is let settle. On the
// xcode-27 image a booted iOS 27.0 simulator ran 241 processes and the load went from 31 to 487 on
// 3 cores, with 0.07 of 7 GB free and no swap (CI run 51997336640's record); touches then went
// minutes without an answer and GitHub lost the runner of 8 of 13 such jobs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, freemem, loadavg } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

/**
 * Services of the simulator's own that no page test needs, by their launchd label: Siri and its suggestions, photos' and media's analysis, News, widgets and their timelines,
 * on-device learning (Biome, Duet, knowledge), Health, Game Center, the App Store's agents, Tips,
 * Weather, Stocks, Home, Shortcuts' indexing. Never search's, the wallpaper's, Safari's, WebKit's, the
 * screen's, the keyboard's, XCTest's, the network's or the system's own.
 */
export const NOT_NEEDED = new RegExp(
	[
		'photoanalysis', 'mediaanalysis', 'newsd', '\\.news\\b',
		'assistant', 'siri', 'chronod', 'widget', 'suggestd', 'parsec', 'duetexpert', 'coreduet', 'knowledge', 'biomed\\b', 'biomesyncd',
		'healthd', 'routined', 'intelligence', 'proactive', 'feedbackd', 'appstore', 'gamed', 'tipsd', 'weather',
		'stocks', 'homed', 'voiceshortcuts', 'shortcuts', 'avatar', 'translationd',
		'textunderstanding', 'inputanalytics', 'contextstore', 'familycircle', 'amsengagement', 'itunescloud'
	].join('|'),
	'i'
);

/** What must never be stopped, whatever its label also says. */
// Search stays (Settings' own search finds its pages, ui.ts `throughSearch`), and the Home Screen's
// wallpaper and posters, which installing a web app goes through.
const KEEP = /spotlight|search|posterboard|wallpaper|biometric|webkit|safari|backboard|springboard|frontboard|runningboard|xctest|testmanager|keyboard|uikit|pasteboard|cfprefs|lsd\b|installd|containermanager|security|trust|nsurlsession|networkd|configd|mdnsresponder|launchd|logd|notifyd|accessibility|ax\w*server/i;

/** The labels of `launchctl list`'s lines ("PID\tStatus\tLabel") that `NOT_NEEDED` names and `KEEP` does not. */
export function notNeeded(listed: string): string[] {
	return listed
		.split('\n')
		.map((line) => line.trim().split(/\s+/)[2])
		.filter((label): label is string => !!label && label !== 'Label' && NOT_NEEDED.test(label) && !KEEP.test(label));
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
 * Stops the services `notNeeded` names (`stop` each; one that cannot be stopped is said and passed),
 * then lets the machine settle; never throws: what was done and what was not are the lines it returns.
 */
export async function takeLoadOff(list: () => Promise<string>, stop: (label: string) => Promise<unknown>, wait: () => Promise<string> = () => settle()): Promise<string[]> {
	const lines: string[] = [];
	let labels: string[] = [];
	try {
		labels = notNeeded(await list());
	} catch (error) {
		lines.push(`The simulator's services could not be listed, none stopped: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
	}
	const stopped: string[] = [];
	const kept: string[] = [];
	for (const label of labels)
		await stop(label).then(
			() => stopped.push(label),
			() => kept.push(label)
		);
	if (labels.length || !lines.length)
		lines.push(`The simulator's services no page test needs, stopped: ${stopped.length}${stopped.length ? ` (${stopped.join(', ')})` : ''}${kept.length ? `; not stopped: ${kept.join(', ')}` : ''}`);
	lines.push(`The machine ${await wait().catch((error: unknown) => `was not let settle: ${error instanceof Error ? error.message : String(error)}`)}`);
	return lines;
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
