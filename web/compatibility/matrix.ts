import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** A known problem outside the app that keeps a target's failures from blocking the gate. */
export interface Quarantine {
	reason: string;
	issue: string;
	expires: string;
}

interface Common {
	/** The GitHub Actions runner label the job runs on. */
	runner: string;
	/** The job's name after `Web / `, and the name of its report folder. */
	id: string;
	quarantine?: Quarantine;
}
export interface DesktopTarget extends Common {
	kind: 'desktop';
	browser: string;
	pictures: boolean;
}
export interface OldTarget extends Common {
	kind: 'old';
	browser: string;
	/** The browser's major version. */
	old: string;
}
export interface OtherTarget extends Common {
	kind: 'other';
	browser: string;
}
export interface SweepTarget extends Common {
	kind: 'sweep';
	browser: string;
	shard: number;
	count: number;
}
export interface IosTarget extends Common {
	kind: 'ios';
	version: string;
	family: 'phone' | 'tablet';
	devices: string[];
	turn: number;
}
export interface AndroidTarget extends Common {
	kind: 'android';
	browser: string;
	api: string;
	family: 'phone' | 'tablet' | 'foldable';
}

/**
 * Each member of `T`, with the keys only other members have as optional `undefined`: code that reads
 * `target.browser ?? 'safari'` on any target type-checks, and `kind` still narrows.
 */
type Exclusive<T, K extends PropertyKey = T extends unknown ? keyof T : never> = T extends unknown
	? T & { [P in Exclude<K, keyof T>]?: undefined }
	: never;

/** One job of the matrix. */
export type Target = Exclusive<
	DesktopTarget | OldTarget | OtherTarget | SweepTarget | IosTarget | AndroidTarget
>;

/** A job of the workflow run, as GitHub's API lists it. */
export interface Job {
	name: string;
	conclusion: string | null;
	html_url?: string;
}

export const targets: Target[] = [];
// Windows 11 is the consumer system. The other two are the servers built from Windows 10 and 11.
for (const runner of [
	'windows-2022',
	'windows-2025',
	'windows-11-arm',
	'ubuntu-22.04',
	'ubuntu-24.04',
	'ubuntu-26.04',
	'macos-15',
	'macos-26'
]) {
	const browsers = ['chrome', 'firefox', 'msedge'];
	if (runner.startsWith('macos')) browsers.push('safari');
	for (const browser of browsers)
		targets.push({
			kind: 'desktop',
			runner,
			browser,
			id: runner + '-' + browser,
			// One of each engine also pictures every page, to show a person what a change looks like.
			pictures: ['ubuntu-24.04-chrome', 'ubuntu-24.04-firefox', 'macos-26-safari'].includes(
				runner + '-' + browser
			)
		});
}
// What Android 12 to 15 shipped with, and Firefox's long-term releases: students do not all update.
// The last five years of each engine, a few releases apart: Chrome as Android 12 shipped it (91) and
// then every fourth; Firefox from 115, the oldest the app is built for and the extended release every
// system of those years still gets (Windows 7 included), and some between; and Edge from 120, the oldest Microsoft still has a driver for (its engine before that
// is Chrome's, tested above).
const OLD = {
	chrome: [91, 96, 100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140, 144, 148, 152, 156],
	firefox: [115, 120, 128, 134, 140, 146, 152, 156],
	msedge: [120, 126, 132, 138, 144, 150, 156]
};
for (const [browser, old] of Object.entries(OLD).flatMap(([b, all]) =>
	all.map((v) => [b, String(v)])
))
	targets.push({
		kind: 'old',
		// Firefox before 120 plays no video with the FFmpeg of Ubuntu 24.04 (6.1): it is run on the
		// system of its own years.
		runner: browser === 'firefox' && +old < 120 ? 'ubuntu-22.04' : 'ubuntu-24.04',
		browser,
		old,
		id: browser + '-' + old
	});
// Every page at each width from 320 to 3840 pixels.
// Browsers built on Chromium that people choose instead of Chrome and Edge, as their makers ship them.
for (const browser of ['brave', 'vivaldi', 'opera'])
	targets.push({ kind: 'other', runner: 'ubuntu-24.04', browser, id: browser });
for (const [browser, runner] of [
	['chrome', 'ubuntu-24.04'],
	['firefox', 'ubuntu-24.04'],
	['safari', 'macos-26']
]) {
	for (let shard = 0; shard < 4; shard++)
		targets.push({
			kind: 'sweep',
			runner,
			browser,
			shard,
			count: 4,
			id: 'widths-' + browser + '-' + shard
		});
}

for (const [version, phone, large, tablet, pro] of [
	[
		'15.5',
		'iPhone 13',
		'iPhone 13 Pro Max',
		'iPad (9th generation)',
		'iPad Pro (12.9-inch) (5th generation)'
	],
	[
		'16.4',
		'iPhone 14',
		'iPhone 14 Pro Max',
		'iPad (10th generation)',
		'iPad Pro (12.9-inch) (6th generation)'
	],
	[
		'17.5',
		'iPhone 15',
		'iPhone 15 Pro Max',
		'iPad Air (5th generation)',
		'iPad Pro (12.9-inch) (6th generation)'
	],
	['18.5', 'iPhone 16', 'iPhone 16 Pro Max', 'iPad (10th generation)', 'iPad Pro 13-inch (M4)'],
	['26.5', 'iPhone 17', 'iPhone 17 Pro Max', 'iPad (A16)', 'iPad Pro 13-inch (M5)'],
	['27.2', 'iPhone 17', 'iPhone 18 Pro Max', 'iPad (A16)', 'iPad Pro 13-inch (M5)']
]) {
	const runner = version.startsWith('27')
		? 'xcode-27'
		: version.startsWith('26')
			? 'macos-26'
			: 'macos-15';
	const compact = runner === 'macos-15' ? 'iPhone SE (3rd generation)' : 'iPhone 17e';
	// One simulator per job: several in a row ran past three hours, when the hosted Mac was lost.
	for (const [family, devices] of [
		['phone', [compact, phone, large]],
		['tablet', [tablet, pro]]
	] as const)
		devices.forEach((device, i) =>
			targets.push({
				kind: 'ios',
				runner,
				version,
				family,
				devices: [device],
				// Every second device of a family turns first and has the larger text.
				turn: i % 2,
				id: `ios-${version}-${family}-${i + 1}`
			})
		);
}
for (const api of ['31', '32', '33', '34', '35', '36', '37.0']) {
	for (const family of ['phone', 'tablet', 'foldable'] as const) {
		for (const browser of ['chrome', 'firefox'])
			targets.push({
				kind: 'android',
				browser,
				runner: 'ubuntu-24.04',
				api,
				family,
				id: 'android-' + api + '-' + family + '-' + browser
			});
	}
}
// Samsung Internet, as Samsung's phones and tablets ship it. Samsung publishes it only for ARM, and the
// emulators that translate ARM on these x86 hosts are Android 11's, the oldest it runs on.
for (const family of ['phone', 'tablet'] as const)
	targets.push({
		kind: 'android',
		browser: 'samsung',
		runner: 'ubuntu-24.04',
		api: '30',
		family,
		id: 'android-30-' + family + '-samsung'
	});
// Start expensive boots early, interleaving device families with quick desktop feedback.
const priority = [
	'ios-18.5-phone-1',
	'android-34-phone-chrome',
	'android-34-phone-firefox',
	'ios-15.5-tablet-1',
	'android-31-tablet-chrome',
	'macos-15-safari',
	'windows-2022-firefox',
	'ios-27.2-tablet-1',
	'android-37.0-foldable-firefox'
];
const rank = (t: Target) => (priority.includes(t.id) ? priority.indexOf(t.id) : priority.length);
targets.sort((a, b) => rank(a) - rank(b));
/**
 * Targets whose failures do not block the gate while a known problem outside the app is open. Each
 * still runs in full every time; its entry names the problem, links its issue and expires, after
 * which the matrix test fails until the entry is renewed or removed.
 */
export const quarantine: Record<string, Quarantine> = {};
for (const [id, entry] of Object.entries(quarantine)) {
	const target = targets.find((t) => t.id === id);
	if (!target) throw Error(`Quarantine names no target: ${id}`);
	target.quarantine = entry;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	appendFileSync(
		process.env.GITHUB_OUTPUT!,
		'matrix=' + JSON.stringify({ include: targets }) + '\n'
	);
}
