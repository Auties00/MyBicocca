// Every job of the compatibility run: systems, browsers and devices, each parsed with zod when this
// module loads, so a malformed target fails here rather than on a runner.
//
// Run directly (`node src/config/matrix.ts`), it writes to $GITHUB_OUTPUT one matrix per system
// (`matrix-linux`, `matrix-windows`, `matrix-macos`, each `{"include": [...]}`) and the slots each may
// use (`max-parallel-linux`, ...). Each group starts its longest jobs first, by the durations the
// publish module last measured (durations.json), with a short one every few so quick results come
// early too.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import {
	CheckedTarget,
	Durations,
	ipadWithoutLayouts,
	MOVABLE_BARS,
	Quarantine,
	type Screen,
	type Target
} from './schema.ts';
import { lowest, old, oldestSamsung, snapshot, snapshotAge } from './support.ts';

type Input = z.input<typeof Target>;
type AndroidInput = Extract<Input, { kind: 'android' }>;

/** The GitHub-hosted runners the matrix may use, and the system group each belongs to. */
export const RUNNERS = {
	'ubuntu-22.04': 'linux',
	'ubuntu-24.04': 'linux',
	'ubuntu-26.04': 'linux',
	'windows-2022': 'windows',
	'windows-2025': 'windows',
	'windows-11-arm': 'windows',
	'macos-15': 'macos',
	'macos-26': 'macos',
	'xcode-27': 'macos'
} as const;
export type Runner = keyof typeof RUNNERS;
export type Group = (typeof RUNNERS)[Runner];
export const GROUPS: readonly Group[] = ['linux', 'windows', 'macos'];

/**
 * GitHub's free plan: 20 jobs at once across the account, of which 5 on macOS. One is kept free for
 * the jobs around the matrix (build, gate, report), so the matrix takes 19.
 */
export const SLOTS = { total: 20, reserved: 1, macos: 5 } as const;
/** GitHub refuses a matrix of more jobs. */
export const MAX_JOBS = 256;
/** Every this many jobs of a group, the shortest left goes next. */
export const INTERLEAVE = 4;

/**
 * A number fixed by a target's id alone, whose bits pick its settings: the same target keeps its
 * settings whatever is added to or removed from the matrix, and the settings of different targets
 * vary independently of each other (FNV-1a, then MurmurHash3's finaliser to spread the bits).
 */
export function seed(id: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
	h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
	h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
	return (h ^ (h >>> 16)) >>> 0;
}

const raw: Input[] = [];

// ── Desktop ──────────────────────────────────────────────────────────────────────────────────────
// Windows 11 is the consumer system; the other two are the servers built from Windows 10 and 11.
const DESKTOP: readonly Runner[] = [
	'windows-2022',
	'windows-2025',
	'windows-11-arm',
	'ubuntu-22.04',
	'ubuntu-24.04',
	'ubuntu-26.04',
	'macos-15',
	'macos-26'
];
// One of each engine also pictures every page, to show a person what a change looks like.
const PICTURES = ['ubuntu-24.04-chrome', 'ubuntu-24.04-firefox', 'macos-26-safari'];
for (const runner of DESKTOP) {
	const browsers = ['chrome', 'firefox', 'msedge'] as const;
	// Both macOS images ship the same Safari: it runs once, on the newer system.
	for (const browser of runner === 'macos-26' ? [...browsers, 'safari' as const] : browsers) {
		const id = `${runner}-${browser}`;
		raw.push({ kind: 'desktop', runner, browser, id, pictures: PICTURES.includes(id) });
	}
}
// The system's display scaling, as laptops ship it: 125% on the server, 150% on the consumer system.
for (const [scale, runner] of [
	[1.25, 'windows-2025'],
	[1.5, 'windows-11-arm']
] as const)
	for (const browser of ['chrome', 'msedge', 'firefox'] as const)
		raw.push({
			kind: 'desktop',
			runner,
			browser,
			scale,
			id: `${runner}-${browser}-${Math.round(scale * 100)}`,
			pictures: false
		});
// What comes next: run in full and reported, never failing the gate.
for (const browser of ['chrome', 'firefox', 'msedge'] as const)
	raw.push({
		kind: 'desktop',
		runner: 'ubuntu-24.04',
		browser,
		channel: 'beta',
		reportOnly: true,
		id: `ubuntu-24.04-${browser}-beta`,
		pictures: false
	});
// Older releases, picked by rule (support.ts): the major is the target. Firefox before 120 plays no
// video with the FFmpeg of Ubuntu 24.04 (6.1): it runs on the system of its own years.
for (const { browser, version, why } of old)
	raw.push({
		kind: 'old',
		runner: browser === 'firefox' && version < 120 ? 'ubuntu-22.04' : 'ubuntu-24.04',
		browser,
		old: version,
		why,
		id: `${browser}-${version}`
	});
// Browsers built on Chromium that people choose instead of Chrome and Edge, as their makers ship them.
for (const browser of ['brave', 'vivaldi', 'opera'] as const)
	raw.push({ kind: 'other', runner: 'ubuntu-24.04', browser, id: browser });
// Every page at each width from 320 to 3840 pixels, in four parts per engine.
export const SWEEP_SHARDS = 4;
for (const [browser, runner] of [
	['chrome', 'ubuntu-24.04'],
	['firefox', 'ubuntu-24.04'],
	['safari', 'macos-26']
] as const)
	for (let shard = 0; shard < SWEEP_SHARDS; shard++)
		raw.push({
			kind: 'sweep',
			runner,
			browser,
			shard,
			count: SWEEP_SHARDS,
			id: `widths-${browser}-${shard}`
		});

// ── iOS ──────────────────────────────────────────────────────────────────────────────────────────
/** Content size categories as factors of the default: Large, Extra Extra Extra Large, Accessibility Medium. */
export const IOS_TEXT = [1, 23 / 17, 28 / 17] as const;
const major = (version: string) => parseInt(version);
/** Whether version `a` comes before `b` (`15.4` before `15.5`, `9` before `15`). */
export const below = (a: string, b: string) => {
	const [x, y] = [a, b].map((v) => v.split('.').map(Number));
	for (let i = 0; i < Math.max(x.length, y.length); i++)
		if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
	return false;
};
// iOS 27 runtimes come with Xcode 27, on GitHub's hosted `xcode-27` image (runner names "GitHub
// Actions <n>", as the other hosted images): the macos-26 image has no iOS 27 simulator runtime.
// Every older iOS runs on macos-26 too: on macOS 15 hosts the simulator's GPU stand-in crashes on the
// map's WebGL (27 of 29 crash reports), and Apple's old runtime packages install up to Xcode 26.99, so
// the map is drawn on every iOS (WebGL off on the iPad Pro only). Decided with the user.
const iosRunner = (version: string): Runner => (major(version) >= 27 ? 'xcode-27' : 'macos-26');

/**
 * The one screen of an iOS job. The bar position is the caller's, chosen per device so every version
 * has each position its system offers; theme, orientation and text size come from the id's seed, so
 * none of them goes with another or with a model.
 */
function iosScreen(id: string, bars?: Screen['bars']): Screen {
	const k = seed(id);
	return {
		text: IOS_TEXT[(k >>> 2) % IOS_TEXT.length],
		dark: ((k >>> 1) & 1) === 1,
		turned: (k & 1) === 1,
		...(bars && { bars })
	};
}

function ios(
	target: Omit<Extract<Input, { kind: 'ios' }>, 'runner' | 'id' | 'screen'>,
	name: string,
	bars?: Screen['bars']
) {
	const id = `ios-${target.version}-${target.family}-${name}`;
	raw.push({ ...target, runner: iosRunner(target.version), id, screen: iosScreen(id, bars) });
}

/**
 * The last runtime of each major, plus the first and latest of the current and previous majors. Per
 * version: a compact, a regular and a large iPhone, a regular iPad and an iPad Pro. Device types are
 * those the runtime knows (a model newer than the runtime is refused).
 */
export const IOS: readonly {
	version: string;
	phones: readonly [compact: string, regular: string, large: string];
	tablets: readonly [regular: string, pro: string];
}[] = [
	{
		version: lowest.safari,
		phones: ['iPhone SE (3rd generation)', 'iPhone 13', 'iPhone 13 Pro Max'],
		tablets: ['iPad (9th generation)', 'iPad Pro (12.9-inch) (5th generation)']
	},
	{
		version: '16.4',
		phones: ['iPhone SE (3rd generation)', 'iPhone 14', 'iPhone 14 Pro Max'],
		tablets: ['iPad (10th generation)', 'iPad Pro (12.9-inch) (6th generation)']
	},
	{
		version: '17.5',
		phones: ['iPhone SE (3rd generation)', 'iPhone 15', 'iPhone 15 Pro Max'],
		tablets: ['iPad Air (5th generation)', 'iPad Pro (12.9-inch) (6th generation)']
	},
	{
		version: '18.7',
		phones: ['iPhone SE (3rd generation)', 'iPhone 16', 'iPhone 16 Pro Max'],
		tablets: ['iPad (10th generation)', 'iPad Pro 13-inch (M4)']
	},
	{
		version: '26.0',
		phones: ['iPhone 16e', 'iPhone 17', 'iPhone 17 Pro Max'],
		tablets: ['iPad (A16)', 'iPad Pro 13-inch (M4)']
	},
	{
		version: '26.6',
		phones: ['iPhone 17e', 'iPhone 17', 'iPhone 17 Pro Max'],
		tablets: ['iPad (A16)', 'iPad Pro 13-inch (M5)']
	},
	{
		version: '27.0',
		phones: ['iPhone 17e', 'iPhone 17', 'iPhone 18 Pro Max'],
		tablets: ['iPad (A16)', 'iPad Pro 13-inch (M5)']
	},
	{
		version: '27.2',
		phones: ['iPhone 17e', 'iPhone 17', 'iPhone 18 Pro Max'],
		tablets: ['iPad (A16)', 'iPad Pro 13-inch (M5)']
	}
];
/**
 * Just below the oldest supported Safari: the app must show a readable "unsupported" page there.
 * Provisioning fetches this runtime as it does 15.5's.
 */
export const IOS_UNSUPPORTED = '15.4';

for (const { version, phones, tablets } of IOS) {
	// The tab bar: at the bottom on the compact iPhone, at the top on the large one, and compact
	// (from iOS 26) or at the bottom on the regular one; on the iPad, separate or compact, except on
	// iPadOS 26.0 to 26.3, which have no such setting: there the bar is left as Safari has it.
	phones.forEach((device, i) =>
		ios(
			{ kind: 'ios', version, family: 'phone', device },
			String(i + 1),
			i === 0 ? 'bottom' : i === 2 ? 'top' : major(version) >= 26 ? 'compact' : 'bottom'
		)
	);
	tablets.forEach((device, i) =>
		ios(
			{ kind: 'ios', version, family: 'tablet', device },
			String(i + 1),
			ipadWithoutLayouts(version) ? undefined : i === 0 ? 'top' : 'compact'
		)
	);
}
ios(
	{ kind: 'ios', version: IOS_UNSUPPORTED, family: 'phone', device: 'iPhone 13' },
	'unsupported',
	'bottom'
);
const newestIos = IOS[IOS.length - 1];
const previousIos = IOS.findLast((r) => major(r.version) < major(newestIos.version))!;
// Firefox for iOS, built on the runner: its toolbar at the bottom and at the top, and on the iPad.
ios(
	{
		kind: 'ios',
		browser: 'firefox',
		version: newestIos.version,
		family: 'phone',
		device: newestIos.phones[1]
	},
	'firefox',
	'bottom'
);
ios(
	{
		kind: 'ios',
		browser: 'firefox',
		version: previousIos.version,
		family: 'phone',
		device: previousIos.phones[2]
	},
	'firefox',
	'top'
);
ios(
	{
		kind: 'ios',
		browser: 'firefox',
		version: newestIos.version,
		family: 'tablet',
		device: newestIos.tablets[0]
	},
	'firefox',
	'top'
);
// The in-app views, with the oldest and the newest system. They have no bar of their own to move.
for (const browser of ['sfsafariviewcontroller', 'wkwebview'] as const)
	for (const release of [IOS[0], newestIos])
		ios(
			{
				kind: 'ios',
				browser,
				version: release.version,
				family: 'phone',
				device: release.phones[1]
			},
			browser
		);

// ── Android ──────────────────────────────────────────────────────────────────────────────────────
/** Android 9 to 17. API 37 is named as its system image is. */
export const ANDROID_LEVELS = [
	'28',
	'29',
	'30',
	'31',
	'32',
	'33',
	'34',
	'35',
	'36',
	'37.0'
] as const;
const api = (level: string) => parseInt(level);
const OLDEST = ANDROID_LEVELS[0];
const NEWEST = ANDROID_LEVELS[ANDROID_LEVELS.length - 1];
/** Hinge profiles need Android 11; earlier levels have phones and tablets only. */
const FOLDABLE_FROM = 30;
/** Samsung Internet, Edge and Opera are built for ARM: Android 11's image translates ARM on x86. */
const ARM = '30';
/** The oldest level the current WebView and Custom Tabs' Chrome install on (Android 10). */
const IN_APP_OLDEST = '29';
/**
 * Firefox per level: on Android 12 to 16 the releases the old suite pinned there, from
 * 115, the oldest the app supports, so several Gecko versions run; on the other levels the current
 * release. Majors: provisioning pins the build and its hash.
 */
const FIREFOX_BY_LEVEL: Readonly<Record<string, string>> = {
	'31': String(lowest.firefox),
	'32': '122',
	'33': '128',
	'34': '136',
	'35': '144',
	'36': '152'
};
/**
 * The current Firefox for Android: the newest the old suite pinned (162.0.1). Mozilla ships Android
 * and desktop releases together, so it is newer than the snapshot month's desktop stable (161) only
 * because the snapshot is older; the weekly pins job moves it.
 */
const FIREFOX_CURRENT = '162';
/** The current Samsung Internet, as the old suite pinned it (31.1.0.83). */
const SAMSUNG_CURRENT = '31';
/**
 * The WebView pinned for the in-app test app: Chrome's stable major at the end of the snapshot's
 * month (statcounter.json), since WebView ships on Chrome's schedule; provisioning pins the build.
 */
const WEBVIEW_PINNED = String(snapshot.stable.chrome);
/** The oldest level the pinned WebView's x86_64 builds install on. */
const WEBVIEW_OLDEST = '32';

const DEVICE = { phone: 'pixel_5', tablet: 'pixel_tablet', foldable: 'pixel_fold' } as const;
const SIZES = {
	phone: [
		['720x1280', 320],
		['1080x2340', 440],
		['1440x3200', 540]
	],
	tablet: [
		['1200x1920', 320],
		['1600x2560', 320]
	]
} as const;
const POSTURES = ['closed', 'half', 'open'] as const;
const CUTOUTS = ['none', 'tall', 'corner', 'hole'] as const;
/** The hole-punch cutout overlay came with Android 11 (API 30); tall and corner exist from Android 9. */
const cutoutsFor = (api: string) =>
	Number(api) >= 30 ? CUTOUTS : CUTOUTS.filter((c) => c !== 'hole');
/** Android font scales, from the smallest Settings offers to the largest. */
export const ANDROID_TEXT = [0.85, 1, 1.15, 1.3, 1.5, 2] as const;
/** A smallest width under 320 dp, from a larger display size. */
const SMALL_DISPLAY = 300;

/**
 * The screens of one emulator. Each setting starts from a value the id's seed picks, with bits of its
 * own, and moves on by one per screen: within a job the screens differ, and across jobs every pair
 * of values meets (matrix.test.ts checks the key pairs). Bars are set only where the browser can move
 * them and the screen is phone-sized; one phone screen in two jobs or so has a display size under
 * 320 dp instead of its density.
 */
function androidScreens(id: string, t: Omit<AndroidInput, 'runner' | 'id' | 'screens'>): Screen[] {
	const k = seed(id);
	const at = (shift: number, i: number, length: number) => ((k >>> shift) + i) % length;
	const count = t.family === 'foldable' ? POSTURES.length : SIZES[t.family].length;
	const movable = MOVABLE_BARS.includes(t.browser) && t.chrome !== 'image';
	const small = (k >>> 8) & 1 ? at(9, 0, count) : -1;
	return Array.from({ length: count }, (_, i): Screen => {
		const screen: Screen = {
			// Gesture navigation came with Android 10 (API 29).
			navigation: Number(t.api) < 29 || at(0, i, 2) ? 'threebutton' : 'gestural',
			text: ANDROID_TEXT[at(12, i, ANDROID_TEXT.length)],
			dark: at(3, i, 2) === 1,
			turned: at(2, i, 2) === 1
		};
		if (t.family === 'foldable') screen.posture = POSTURES[i];
		else {
			const [size, density] = SIZES[t.family][i];
			screen.size = size;
			if (t.family === 'phone' && i === small) screen.displaySize = SMALL_DISPLAY;
			else screen.density = density;
			const cutouts = cutoutsFor(t.api);
			screen.cutout = cutouts[at(4, i, cutouts.length)];
		}
		if (movable && (t.family === 'phone' || screen.posture === 'closed'))
			screen.bars = at(1, i, 2) ? 'bottom' : 'top';
		return screen;
	});
}

function android(target: Omit<AndroidInput, 'runner' | 'id' | 'screens' | 'device'>, name: string) {
	const id = `android-${target.api}-${target.family}-${name}`;
	const t = { ...target, device: DEVICE[target.family] };
	raw.push({ ...t, runner: 'ubuntu-24.04', id, screens: androidScreens(id, t) });
}
const families = (level: string) =>
	api(level) >= FOLDABLE_FROM
		? (['phone', 'tablet', 'foldable'] as const)
		: (['phone', 'tablet'] as const);

for (const level of ANDROID_LEVELS)
	for (const family of families(level)) {
		// The current Chrome, pinned, on every level (on Android 9, its last: Chrome 138).
		android(
			{
				kind: 'android',
				browser: 'chrome',
				api: level,
				family,
				image: 'playstore',
				chrome: 'pinned'
			},
			'chrome'
		);
		android(
			{
				kind: 'android',
				browser: 'firefox',
				api: level,
				family,
				image: 'google_apis',
				browserVersion: FIREFOX_BY_LEVEL[level] ?? FIREFOX_CURRENT
			},
			'firefox'
		);
	}
// The image's own Chrome on the oldest level: what a phone that never updated runs, which may be
// older than the oldest Chrome the app supports.
for (const family of families(OLDEST))
	android(
		{
			kind: 'android',
			browser: 'chrome',
			api: OLDEST,
			family,
			image: 'playstore',
			chrome: 'image'
		},
		'chrome-image'
	);
// Samsung Internet, current and the oldest on a Chromium the app supports, as its phones, tablets and
// foldables ship it; Edge the same; Opera on phones and tablets.
for (const family of families(ARM)) {
	for (const [which, version] of [
		['oldest', String(oldestSamsung())],
		['current', SAMSUNG_CURRENT]
	] as const)
		android(
			{
				kind: 'android',
				browser: 'samsung',
				api: ARM,
				family,
				image: 'google_apis',
				browserVersion: version
			},
			`samsung-${which}`
		);
	android({ kind: 'android', browser: 'edge', api: ARM, family, image: 'google_apis' }, 'edge');
}
for (const family of ['phone', 'tablet'] as const)
	android({ kind: 'android', browser: 'opera', api: ARM, family, image: 'google_apis' }, 'opera');
// The in-app views, on the oldest level they install on and the newest: Chrome's Custom Tabs, and the
// system WebView, pinned (its x86 builds need API 32).
for (const level of [IN_APP_OLDEST, NEWEST])
	android(
		{
			kind: 'android',
			browser: 'customtabs',
			api: level,
			family: 'phone',
			image: 'playstore',
			host: 'chrome'
		},
		'customtabs'
	);
for (const level of [WEBVIEW_OLDEST, NEWEST])
	android(
		{
			kind: 'android',
			browser: 'webview',
			api: level,
			family: 'phone',
			image: 'google_apis',
			browserVersion: WEBVIEW_PINNED
		},
		'webview'
	);

// ── Quarantine ───────────────────────────────────────────────────────────────────────────────────
/**
 * Targets whose failures do not block the gate while a known problem outside the app is open. Each
 * still runs in full every time; its entry names the problem, links its issue and expires. Once it
 * has expired the gate fails on it until the entry is renewed or removed; the matrix only warns.
 */
export const quarantine: Readonly<Record<string, Quarantine>> = z
	.record(z.string(), Quarantine)
	.parse({});

/** Today's date in UTC, as quarantine expiries are written. */
const todayUtc = () => new Date().toISOString().slice(0, 10);

/** Whether a quarantine entry has run out: it holds through its expiry day, `today` being `YYYY-MM-DD`. */
export function expired(entry: Quarantine, today: string = todayUtc()): boolean {
	return entry.expires < today;
}

/**
 * The targets with their quarantine entries set. Throws when an entry names no target or links
 * something other than a GitHub issue.
 */
export function quarantined(
	list: readonly Target[],
	entries: Readonly<Record<string, Quarantine>>
): Target[] {
	const out = list.map((t) => ({ ...t }));
	for (const [id, entry] of Object.entries(entries)) {
		const target = out.find((t) => t.id === id);
		if (!target) throw Error(`Quarantine names no target: ${id}`);
		if (!/^https:\/\/github\.com\/[^/]+\/[^/]+\/issues\/\d+$/.test(entry.issue))
			throw Error(`Quarantine of ${id} links no GitHub issue: ${entry.issue}`);
		target.quarantine = Quarantine.parse(entry);
	}
	return out;
}

// ── Checks and order ─────────────────────────────────────────────────────────────────────────────
function build(): Target[] {
	const out = raw.map((t) => {
		const parsed = CheckedTarget.safeParse(t);
		if (!parsed.success) throw Error(`Target ${t.id}: ${z.prettifyError(parsed.error)}`);
		return parsed.data;
	});
	if (!below(IOS_UNSUPPORTED, lowest.safari))
		throw Error(
			`iOS ${IOS_UNSUPPORTED} is not below the oldest supported Safari, ${lowest.safari}`
		);
	const ids = new Set<string>();
	for (const t of out) {
		if (ids.has(t.id)) throw Error(`Two targets are named ${t.id}`);
		ids.add(t.id);
		if (!(t.runner in RUNNERS)) throw Error(`${t.id}: ${t.runner} is not an allowed runner`);
	}
	if (out.length >= MAX_JOBS)
		throw Error(`${out.length} jobs: GitHub allows fewer than ${MAX_JOBS}`);
	return quarantined(out, quarantine);
}

/** Every target, in the order written, with its quarantine entry. */
export const targets: readonly Target[] = build();

export const groupOf = (target: Pick<Target, 'runner'>): Group => RUNNERS[target.runner as Runner];

/** Minutes a job is expected to take before it has been measured. */
export function estimate(target: Target): number {
	switch (target.kind) {
		case 'ios':
			return 150;
		case 'android':
			return 45 * target.screens.length;
		case 'desktop':
			return 75;
		case 'sweep':
			return 60;
		case 'old':
		case 'other':
			return 45;
	}
}

const DURATIONS = fileURLToPath(new URL('./durations.json', import.meta.url));

/** The last measured durations (the `Durations` format of schema.ts), or none before the first. */
export function readDurations(file = DURATIONS): Durations | undefined {
	if (!existsSync(file)) return undefined;
	return Durations.parse(JSON.parse(readFileSync(file, 'utf8')));
}

export const minutesOf = (target: Target, durations?: Durations) =>
	durations?.minutes[target.id] ?? estimate(target);

/**
 * The order jobs start in: longest first, so the long ones end early, except that every
 * `INTERLEAVE`th is the shortest left, so quick jobs (desktop, sweeps) give results early instead of
 * all waiting behind the simulators. Equal ones keep the written order.
 */
export function ordered(list: readonly Target[], durations?: Durations): Target[] {
	const sorted = list
		.map((t, i) => ({ t, i, m: minutesOf(t, durations) }))
		.sort((a, b) => b.m - a.m || a.i - b.i)
		.map(({ t }) => t);
	const out: Target[] = [];
	let lo = 0;
	let hi = sorted.length - 1;
	while (lo <= hi) out.push((out.length + 1) % INTERLEAVE === 0 ? sorted[hi--] : sorted[lo++]);
	return out;
}

export interface Plan {
	group: Group;
	targets: Target[];
	maxParallel: number;
}

/**
 * One matrix per system, each with its slots: macOS has its own 5; Linux and Windows share the rest
 * of the matrix's 19, split so that the later of the two is expected to finish as early as possible.
 */
export function plan(list: readonly Target[] = targets, durations = readDurations()): Plan[] {
	const by = (group: Group) =>
		ordered(
			list.filter((t) => groupOf(t) === group),
			durations
		);
	const [linux, windows, macos] = GROUPS.map(by);
	const total = (jobs: Target[]) => jobs.reduce((sum, t) => sum + minutesOf(t, durations), 0);
	const longest = (jobs: Target[]) => Math.max(0, ...jobs.map((t) => minutesOf(t, durations)));
	const span = (jobs: Target[], slots: number) =>
		slots ? Math.max(total(jobs) / slots, longest(jobs)) : jobs.length ? Infinity : 0;
	const macSlots = Math.min(SLOTS.macos, macos.length);
	const shared = SLOTS.total - SLOTS.reserved - macSlots;
	let best = { linux: Math.min(shared, linux.length), windows: 0, span: Infinity };
	const most = Math.min(windows.length, shared - (linux.length ? 1 : 0));
	for (let w = windows.length ? 1 : 0; w <= most; w++) {
		const l = Math.min(shared - w, linux.length);
		const longer = Math.max(span(linux, l), span(windows, w));
		if (longer < best.span) best = { linux: l, windows: w, span: longer };
	}
	return [
		{ group: 'linux', targets: linux, maxParallel: best.linux },
		{ group: 'windows', targets: windows, maxParallel: best.windows },
		{ group: 'macos', targets: macos, maxParallel: macSlots }
	];
}

/** The lines for $GITHUB_OUTPUT. */
export function outputs(plans: readonly Plan[]): string {
	return plans
		.map(
			(p) =>
				`matrix-${p.group}=${JSON.stringify({ include: p.targets })}\n` +
				`max-parallel-${p.group}=${p.maxParallel}\n`
		)
		.join('');
}

function main() {
	const output = process.env.GITHUB_OUTPUT;
	if (!output) {
		console.error(
			'GITHUB_OUTPUT is not set: run this in a GitHub Actions step, or set it to a file.'
		);
		process.exit(1);
	}
	// The run goes ahead: the gate fails on an expired entry once the results are in.
	for (const [id, entry] of Object.entries(quarantine))
		if (expired(entry))
			console.log(
				`::warning title=Quarantine::${id} expired on ${entry.expires}: renew or remove it (${entry.issue})`
			);
	const age = snapshotAge();
	if (age > 45)
		console.log(
			`::warning title=Support::The StatCounter snapshot (src/config/statcounter.json) is ${age} days old`
		);
	const durations = readDurations();
	const plans = plan(targets, durations);
	for (const p of plans) {
		if (!p.targets.length) {
			console.error(`The ${p.group} matrix is empty, which GitHub refuses`);
			process.exit(1);
		}
		const hours = p.targets.reduce((sum, t) => sum + minutesOf(t, durations), 0) / 60;
		console.log(
			`${p.group}: ${p.targets.length} jobs, ${p.maxParallel} at once, about ${hours.toFixed(0)} job-hours`
		);
	}
	appendFileSync(output, outputs(plans));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main();
