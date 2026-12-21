// `pins.ts refresh`: updates what is safe to update unattended (the measured durations, the
// StatCounter snapshot, the desktop lockfile) and reports the newer releases a person decides on.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { DURATIONS_FILE, STATCOUNTER_FILE } from '../config/files.ts';
import { FIREFOX_CURRENT, SAMSUNG_CURRENT, UIAUTOMATOR2 } from '../config/pins.ts';
import { Durations } from '../config/schema.ts';
import { Snapshot } from '../config/support.ts';
import {
	CHROME_STABLE,
	EDGE,
	FIREFOX,
	GECKODRIVER,
	OPERA,
	SAMSUNG,
	TESTDPC,
	WEBVIEW
} from '../devices/android/pins.ts';
import { readLock, type Lock, type Release } from '../devices/desktop/releases.ts';
import { PINS as IOS_PINS } from '../devices/ios/versions.ts';
import { messageOf } from '../errors.ts';
import { ANDROID_SOURCE, GRADLE_SOURCE, GRADLE_WRAPPER, IOS_SOURCE, parseProperties } from './collect.ts';
import { byVersion } from './lock.ts';
import { json, realNet, text, type Net } from './net.ts';
import { chromeChannels, newerSnapshot } from './statcounter.ts';

/**
 * lock.ts --matrix runs in a fresh process: it imports config/matrix.ts, which reads the snapshot
 * when the module loads, and this process loaded the snapshot from before the refresh rewrote it.
 */
const LOCK_SCRIPT = fileURLToPath(new URL('../cli/lock.ts', import.meta.url));
const CONFIG_PINS_SOURCE = 'config/pins.ts';

// ---------------------------------------------------------------------------------------------
// The desktop lockfile

/**
 * How far behind Chrome's stable milestone Brave, Vivaldi and Opera may be: Brave follows Chrome's
 * stable within days, Vivaldi stays up to two milestones behind (it follows Chromium's extended
 * stable), Opera up to three. Six leaves room, and matches the window the lockfile was started with.
 */
export const CHROMEDRIVER_BEHIND = 6;

/**
 * The Chromium milestones whose chromedriver must be pinned for Brave, Vivaldi and Opera, whichever
 * release their repositories serve this week: from CHROMEDRIVER_BEHIND below Chrome's stable to its
 * Beta, plus any milestone seen in a browser's own release (Brave's), each only where Chrome for
 * Testing publishes a driver. The engine is read from the installed browser only at run time, and
 * none of the three publishes it in its package index: a window is what can be known in advance.
 */
export function chromedriverMilestones(
	channels: { stable: number; beta: number },
	published: ReadonlySet<number>,
	seen: readonly number[] = []
): number[] {
	const wanted = new Set(seen);
	for (let m = channels.stable - CHROMEDRIVER_BEHIND; m <= channels.beta; m++) wanted.add(m);
	return [...wanted].filter((m) => published.has(m)).sort((a, b) => a - b);
}

/** What lock.ts added: `chrome 133: 133.0.6943.141`, per platform when there are several. */
export function lockAdditions(before: Lock, after: Lock): string[] {
	const out: string[] = [];
	const platforms = Object.keys(after);
	for (const platform of platforms)
		for (const [browser, releases] of Object.entries(after[platform] ?? {}))
			for (const [major, release] of Object.entries(releases ?? {})) {
				const old = (before[platform] as Record<string, Record<string, Release> | undefined> | undefined)?.[browser]?.[major];
				if (JSON.stringify(old) === JSON.stringify(release)) continue;
				const name = `${platforms.length > 1 ? platform + ' ' : ''}${browser} ${major}`;
				out.push(old ? `${name}: re-pinned as ${release.version}` : `${name}: ${release.version}`);
			}
	return out;
}

const GithubRelease = z.object({ name: z.string().nullish() });
const GithubTag = z.object({ tag_name: z.string() });
const PerMilestone = z.object({ milestones: z.record(z.string(), z.unknown()) });
const Versioned = z.object({ version: z.string() });

function githubHeaders(): Record<string, string> {
	const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
	return {
		Accept: 'application/vnd.github+json',
		'User-Agent': 'mybicocca-compatibility-pins',
		...(token ? { Authorization: `Bearer ${token}` } : {})
	};
}

/** Brave's Chromium milestone, from its newest release's name (`Release v1.101.67 (Chromium 159.0…)`). */
async function braveMilestone(net: Net): Promise<number> {
	const release = await json(net, 'https://api.github.com/repos/brave/brave-browser/releases/latest', GithubRelease, {
		headers: githubHeaders()
	});
	const milestone = release.name?.match(/Chromium (\d+)\./)?.[1];
	if (!milestone) throw Error(`Brave's newest release names no Chromium: ${release.name}`);
	return Number(milestone);
}

function runLock(specs: readonly string[]): Promise<void> {
	return new Promise((done, fail) => {
		const child = spawn(process.execPath, [LOCK_SCRIPT, '--matrix', ...specs], { stdio: 'inherit' });
		child.on('error', fail);
		child.on('exit', (code, signal) =>
			code === 0 ? done() : fail(Error(`lock.ts --matrix ${specs.join(' ')} ended with ${signal ?? `exit code ${code}`}`))
		);
	});
}

// ---------------------------------------------------------------------------------------------
// Newer releases a person decides on

const githubLatest = (net: Net, repository: string) =>
	json(net, `https://api.github.com/repos/${repository}/releases/latest`, GithubTag, {
		headers: githubHeaders()
	}).then((r) => r.tag_name);

/** The newest stable release an APKMirror app page lists, from its release links. */
export function latestOnApkMirror(listing: string, app: string): string | undefined {
	const escaped = app.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const releases = [...listing.matchAll(new RegExp(`href="/apk/${escaped}/([a-z0-9-]+)-release/"`, 'g'))]
		.map((m) => m[1])
		.filter((slug) => !/(?:^|-)(?:beta|alpha|canary|dev)(?:-|$)/.test(slug))
		.map((slug) => slug.match(/(\d+(?:-\d+)+)$/)?.[1]?.replace(/-/g, '.'))
		.filter((v): v is string => !!v)
		.sort(byVersion);
	return releases.at(-1);
}

/**
 * The newest release APKMirror lists of an app, by its `<org>/<app>`: news only, where APKMirror lets
 * this machine through (it answers GitHub's runners with a Cloudflare challenge).
 */
async function apkMirrorLatest(net: Net, app: string): Promise<string> {
	const latest = latestOnApkMirror(await net.page(`https://www.apkmirror.com/apk/${app}/`, 'https://www.apkmirror.com/'), app);
	if (!latest) throw Error(`APKMirror lists no release of ${app}`);
	return latest;
}

/** How Google Play's pins are updated: from a person's machine, since the dispenser refuses runners. */
const PLAY_UPDATE = '`node src/cli/mirror.ts update` from your PC';

/** Opera's build folder (`10500`) in an APK address. */
const operaFolder = (url: string) => url.match(/\/android\/(\d+)\//)?.[1] ?? '';

interface Watched {
	what: string;
	pinned: string;
	where: string;
	latest: (net: Net) => Promise<string>;
}

/** The pins a person updates, and where each one's newest release is read. */
function watched(): Watched[] {
	const chromeAndroid = (net: Net) =>
		json(net, 'https://chromiumdash.appspot.com/fetch_releases?channel=Stable&platform=Android&num=1', z.array(Versioned)).then(
			([release]) => {
				if (!release) throw Error('chromiumdash names no stable Chrome for Android');
				return release.version;
			}
		);
	const webview = Object.values(WEBVIEW)
		.map((p) => p.version)
		.sort(byVersion)
		.at(-1)!;
	const firefoxAndroid = FIREFOX[FIREFOX_CURRENT];
	const samsung = SAMSUNG[SAMSUNG_CURRENT];
	const gradle = parseProperties(readFileSync(GRADLE_WRAPPER, 'utf8')).distributionUrl ?? '';
	const npmLatest = (name: string) => (net: Net) =>
		json(net, `https://registry.npmjs.org/${name}/latest`, Versioned).then((r) => r.version);
	return [
		{ what: 'Chrome for Android', pinned: CHROME_STABLE.version, where: `${ANDROID_SOURCE}: ${PLAY_UPDATE}`, latest: chromeAndroid },
		{ what: 'Android System WebView', pinned: webview, where: `${ANDROID_SOURCE}: ${PLAY_UPDATE}`, latest: chromeAndroid },
		{
			what: 'Firefox for Android',
			pinned: firefoxAndroid.version,
			where: `${ANDROID_SOURCE}, ${CONFIG_PINS_SOURCE} (FIREFOX_CURRENT)`,
			latest: (net) =>
				json(net, 'https://product-details.mozilla.org/1.0/mobile_versions.json', Versioned).then((r) => r.version)
		},
		{
			what: 'Samsung Internet',
			pinned: samsung.version,
			where: `${ANDROID_SOURCE}, ${CONFIG_PINS_SOURCE} (SAMSUNG_CURRENT): ${PLAY_UPDATE}`,
			latest: (net) => apkMirrorLatest(net, 'samsung-electronics-co-ltd/samsung-internet-for-android')
		},
		{
			what: 'Edge for Android',
			pinned: EDGE.version,
			where: `${ANDROID_SOURCE}: ${PLAY_UPDATE}`,
			latest: (net) => apkMirrorLatest(net, 'microsoft-corporation/microsoft-edge')
		},
		{
			what: "Opera for Android (build folder on Opera's server)",
			pinned: operaFolder(OPERA.source.kind === 'direct' ? OPERA.source.url : ''),
			where: ANDROID_SOURCE,
			latest: async (net) => {
				const listing = await text(net, 'https://get.geo.opera.com/pub/opera/android/');
				const folders = [...listing.matchAll(/href="(\d+)\/"/g)].map((m) => m[1]).sort(byVersion);
				if (!folders.length) throw Error("Opera's server lists no build folder");
				return folders.at(-1)!;
			}
		},
		{ what: 'TestDPC', pinned: TESTDPC.version, where: ANDROID_SOURCE, latest: (net) => githubLatest(net, 'googlesamples/android-testdpc') },
		{
			what: 'geckodriver',
			pinned: Object.keys(GECKODRIVER).sort(byVersion).at(-1)!,
			where: `${ANDROID_SOURCE}, devices/desktop/releases.ts`,
			latest: (net) => githubLatest(net, 'mozilla/geckodriver')
		},
		{ what: 'Appium UiAutomator2 driver', pinned: UIAUTOMATOR2, where: CONFIG_PINS_SOURCE, latest: npmLatest('appium-uiautomator2-driver') },
		{ what: 'Firefox for iOS (tag)', pinned: IOS_PINS.firefox, where: IOS_SOURCE, latest: (net) => githubLatest(net, 'mozilla-mobile/firefox-ios') },
		{ what: 'Appium', pinned: IOS_PINS.appium, where: IOS_SOURCE, latest: npmLatest('appium') },
		{ what: 'Appium XCUITest driver', pinned: IOS_PINS.xcuitest, where: IOS_SOURCE, latest: npmLatest('appium-xcuitest-driver') },
		{
			what: 'Gradle (in-app test apps)',
			pinned: gradle.match(/gradle-([\d.]+)-/)?.[1] ?? gradle,
			where: GRADLE_SOURCE,
			latest: (net) => json(net, 'https://services.gradle.org/versions/current', Versioned).then((r) => r.version)
		}
	];
}

// ---------------------------------------------------------------------------------------------
// The measured durations

/**
 * The new content of durations.json from the one main's run uploaded: checked by the schema (a
 * malformed artifact throws), and kept only when measured later than the file it would replace.
 */
export function durationsUpdate(downloaded: string, current: string | undefined): { content?: string; line: string } {
	const parsed = Durations.safeParse(JSON.parse(downloaded));
	if (!parsed.success) throw Error(`the durations artifact does not match the Durations schema: ${z.prettifyError(parsed.error)}`);
	const next = parsed.data;
	const from = next.run ? ` (${next.run})` : '';
	if (current !== undefined) {
		const previous = Durations.parse(JSON.parse(current));
		if (Date.parse(previous.measured) >= Date.parse(next.measured))
			return { line: `durations.json: measured ${previous.measured}, nothing newer on main${from}` };
	}
	return {
		content: JSON.stringify(next, null, '\t') + '\n',
		line: `durations.json: ${Object.keys(next.minutes).length} targets measured ${next.measured}${from}`
	};
}

// ---------------------------------------------------------------------------------------------
// refresh

interface RefreshReport {
	updated: string[];
	newer: string[];
	current: string[];
	notes: string[];
	failed: string[];
}

export async function refresh(
	net: Net = realNet,
	now = new Date(),
	options: { durations?: string } = {}
): Promise<RefreshReport> {
	const report: RefreshReport = { updated: [], newer: [], current: [], notes: [], failed: [] };

	if (!options.durations) report.notes.push('durations.json left as it is: no --durations file given');
	else if (!existsSync(options.durations))
		report.notes.push(`durations.json left as it is: main's recent runs left no durations artifact (${options.durations})`);
	else
		try {
			const current = existsSync(DURATIONS_FILE) ? readFileSync(DURATIONS_FILE, 'utf8') : undefined;
			const update = durationsUpdate(readFileSync(options.durations, 'utf8'), current);
			if (update.content) {
				writeFileSync(DURATIONS_FILE, update.content);
				report.updated.push(update.line);
			} else report.current.push(update.line);
		} catch (error) {
			report.failed.push(`durations.json left as it is: ${messageOf(error)}`);
		}

	// The snapshot first: lock.ts --matrix pins the old releases the new snapshot asks for.
	try {
		const current = Snapshot.parse(JSON.parse(readFileSync(STATCOUNTER_FILE, 'utf8')));
		const next = await newerSnapshot(current, now, net);
		if (next) {
			writeFileSync(STATCOUNTER_FILE, JSON.stringify(next, null, '\t') + '\n');
			const stable = Object.entries(next.stable).map(([b, v]) => `${b} ${v}`).join(', ');
			report.updated.push(`StatCounter snapshot: ${current.month} to ${next.month} (stable at its end: ${stable})`);
		} else report.current.push(`StatCounter snapshot: ${current.month} is the newest complete month`);
	} catch (error) {
		report.failed.push(`StatCounter snapshot left as it is: ${messageOf(error)}`);
	}

	try {
		const before = readLock();
		const channels = await chromeChannels(net);
		const { milestones } = await json(
			net,
			'https://googlechromelabs.github.io/chrome-for-testing/latest-versions-per-milestone.json',
			PerMilestone
		);
		const seen: number[] = [];
		try {
			seen.push(await braveMilestone(net));
		} catch (error) {
			report.notes.push(`Brave's Chromium not read (the milestone window still covers it): ${messageOf(error)}`);
		}
		const wanted = chromedriverMilestones(channels, new Set(Object.keys(milestones).map(Number)), seen);
		const missing = wanted.filter((m) => !before.linux?.chromedriver?.[String(m)]);
		try {
			await runLock(missing.map((m) => `chromedriver:${m}`));
		} finally {
			// lock.ts writes after each pin: what it pinned before a failure is kept and reported.
			const added = lockAdditions(before, readLock());
			for (const line of added) report.updated.push(`releases.lock.json: ${line}`);
			if (!added.length)
				report.current.push(`releases.lock.json: every old release the matrix asks for, and chromedriver ${wanted[0]}–${wanted.at(-1)}`);
		}
	} catch (error) {
		report.failed.push(`releases.lock.json: ${messageOf(error)}`);
	}

	for (const item of watched()) {
		try {
			const latest = await item.latest(net);
			if (byVersion(latest, item.pinned) > 0)
				report.newer.push(`${item.what}: ${latest} (pinned ${item.pinned}, in ${item.where})`);
			else report.current.push(`${item.what}: ${item.pinned}`);
		} catch (error) {
			report.notes.push(`${item.what}: newest release not read: ${messageOf(error)}`);
		}
	}
	return report;
}

export function formatRefresh(report: RefreshReport): string {
	const section = (title: string, lines: string[]) => (lines.length ? [`### ${title}`, ...lines.map((l) => `- ${l}`), ''] : []);
	return [
		'## Pins refreshed',
		'',
		...section('Failed', report.failed),
		...section('Updated', report.updated),
		...section('Newer available (a person updates these)', report.newer),
		...section('Could not look up', report.notes),
		...section('Up to date', report.current)
	].join('\n');
}
