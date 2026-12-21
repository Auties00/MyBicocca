// The R2 mirror of the Android pins GitHub's runners cannot download: APKMirror answers them with a
// Cloudflare challenge, and Google Play's token dispenser with HTTP 403, so the Android jobs ask the
// mirror first (devices/android/download.ts, MYBICOCCA_APK_MIRROR). Run from web/compatibility, by a
// person, on a machine both let through:
//
//   node src/cli/mirror.ts update [--dry-run] [--only <app>]… [--download-only] [--ref <branch>] [--keep <dir>]
//     For each app pinned from Google Play (PLAY_APPS in devices/android/pins.ts: Chrome, the
//     WebView, Edge, Samsung Internet), asks Google Play for the release it publishes to the app's
//     device profile. A newer release than the pinned one has every file (base APK and splits)
//     downloaded, measured, hashed and its manifest read (aapt2: package, versionCode, lowest API
//     level, no Trichrome library), then stored on the mirror under its SHA-256; only then are its
//     pins written into devices/android/pins.ts (and SAMSUNG_CURRENT into config/pins.ts when
//     Samsung's major moves), for the person to commit. A pinned release the mirror lacks is
//     downloaded again, its hashes checked against the pins, and stored.
//     - `--dry-run`: asks Google Play and the mirror only: nothing is downloaded, stored or written.
//     - `--download-only`: downloads and hashes, and prints the pins it would write; nothing stored.
//     - `--only chrome --only edge`: these apps only.
//     - `--keep <dir>`: downloads into <dir> and keeps them (by default, a temporary folder, deleted).
//     Storing: with R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET and R2_PUBLIC_URL
//     set, straight to R2. Without them, through GitHub with your own gh login: a draft release holds
//     the files, .github/workflows/web-compatibility-apk-mirror.yml stores them with the repository's
//     R2 secrets, the public address is checked, the draft deleted. GitHub dispatches that workflow
//     only once the default branch holds it; `--ref` picks the branch whose version runs (the
//     default branch when absent).
//
//   node src/cli/mirror.ts
//     Every pinned APKMirror and Google Play file the mirror lacks, downloaded (APKMirror's from
//     APKMirror; a Play release by its pinned versionCode, while Google Play still delivers it), its
//     SHA-256 checked, and stored straight to R2 (the R2_* variables above).
//
//   node src/cli/mirror.ts store <dir>
//     The APK mirror workflow's step: every .apk in <dir> stored in R2 under its own SHA-256, written
//     once, and checked on the public address.
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Env } from '../config/env.ts';
import { targets } from '../config/matrix.ts';
import { sha256Of } from '../download.ts';
import { fetchPin, mirrorUrl } from '../devices/android/download.ts';
import { SAMSUNG_CURRENT } from '../config/pins.ts';
import {
	CHROME_STABLE,
	EDGE,
	PLAY_APPS,
	PLAY_RELEASES,
	WEBVIEW,
	allPins,
	apiLevel,
	pinsFor,
	samsungFor,
	type Pin,
	majorOf,
	playFile,
	playPin,
	type PinFile,
	type PlayApp,
	type PlayAppName,
	type PlayRelease
} from '../devices/android/pins.ts';
import { badging, dumpApk, staticLibraries } from '../devices/android/provision.ts';
import { messageOf } from '../errors.ts';
import {
	decide,
	directRoute,
	wanted,
	gh,
	githubRoute,
	head,
	mirrored,
	nextReleases,
	renderReleases,
	withReleases,
	withSamsungCurrent,
	type Decision,
	type Route,
	type Upload
} from '../pins/mirror.ts';
import { Play, type Published } from '../pins/play/release.ts';
import { R2Store, r2Env } from '../publish/store.ts';

const PINS_FILE = fileURLToPath(new URL('../devices/android/pins.ts', import.meta.url));
const CONFIG_PINS_FILE = fileURLToPath(new URL('../config/pins.ts', import.meta.url));

const log = (line: string) => console.log(line);

/** The R2 store, when the environment has its keys. */
function r2(): R2Store | undefined {
	const env = r2Env(process.env);
	return env.ok ? R2Store.fromEnv(env.env) : undefined;
}

/**
 * The mirror's public address, where the pinned files are looked for: the environment's
 * (MYBICOCCA_APK_MIRROR, R2_PUBLIC_URL), else the repository's variables through gh, else none.
 */
async function publicUrl(): Promise<string | undefined> {
	const env = process.env;
	const given = Env.pick({ MYBICOCCA_APK_MIRROR: true }).parse(env).MYBICOCCA_APK_MIRROR ?? env.R2_PUBLIC_URL;
	if (given) return given;
	for (const name of ['R2_PUBLIC_URL', 'ANDROID_PREVIEW_PUBLIC_URL']) {
		const value = (await gh(['variable', 'get', name]).catch(() => '')).trim();
		if (value) return value;
	}
	return undefined;
}

/** The WebView majors the matrix asks for: releases below the lowest are dropped. */
function askedMajors(): Partial<Record<PlayAppName, string[]>> {
	const webview = targets.flatMap((t) => (t.kind === 'android' && t.browser === 'webview' && t.browserVersion ? [t.browserVersion] : []));
	return { webview };
}

/** Checks a downloaded release's base APK: the package and version asked, and no Trichrome library. */
async function checkManifest(app: PlayAppName, versionCode: number, base: string): Promise<{ versionName: string; minSdk: number }> {
	const { package: pkg, what } = PLAY_APPS[app];
	const found = badging(await dumpApk(base, 'badging'));
	if (found.package !== pkg) throw Error(`${what}: the base APK is ${found.package}, not ${pkg}`);
	if (found.versionCode !== versionCode) throw Error(`${what}: the base APK is versionCode ${found.versionCode}, not ${versionCode}`);
	const trichrome = staticLibraries(await dumpApk(base, 'xmltree')).find((l) => l.startsWith('com.google.android.trichromelibrary'));
	if (trichrome) throw Error(`${what} ${found.versionName} is linked against ${trichrome}: pins.ts must pin it as its \`needs\` first`);
	return found;
}

interface Planned {
	app: PlayAppName;
	published: Published;
	decision: Decision;
	/** A pinned release's files the mirror lacks. */
	missing: PinFile[];
}

/** One line on an app's state. */
function describe({ app, published, decision, missing }: Planned): string {
	const { what, profile } = PLAY_APPS[app];
	const { variant } = PLAY_APPS[app] as PlayApp;
	const code = variant === undefined ? `(${published.version.code})` : `(asked as variant ${String(variant).padStart(2, '0')}: ${published.version.code})`;
	const play = `Google Play publishes ${published.version.name} ${code} to ${profile}`;
	if (decision.kind === 'current') {
		const { release } = decision;
		const state = missing.length ? `the mirror lacks ${missing.map((f) => f.name).join(', ')}` : 'mirrored';
		const older = release.versionCode > published.version.code ? ` (pinned ${release.versionName} is newer: kept)` : '';
		return `${what}: ${play}; pinned${older}, ${release.files.length} files, ${state}`;
	}
	const before = decision.replaces ? `${decision.replaces.versionName} (${decision.replaces.versionCode})` : `${pinnedNow(app)} (not from Google Play yet)`;
	return `${what}: ${play}; pinned ${before}: update`;
}

/** The pins an app's first Play release takes the place of. */
const BEFORE_PLAY: Record<PlayAppName, () => Pin[]> = {
	chrome: () => [CHROME_STABLE],
	webview: () => Object.values(WEBVIEW),
	edge: () => [EDGE],
	samsung: () => [samsungFor(SAMSUNG_CURRENT)]
};

/**
 * The lowest API level the matrix installs an app on (its pins in BEFORE_PLAY): a release whose
 * manifest asks more would fail those targets.
 */
function lowestApi(app: PlayAppName): number {
	const pins = new Set(BEFORE_PLAY[app]());
	const levels = targets.flatMap((t) => {
		if (t.kind !== 'android') return [];
		try {
			return pinsFor(t).some((p) => pins.has(p)) ? [apiLevel(t.api)] : [];
		} catch {
			return [];
		}
	});
	return Math.min(...levels);
}

/** What an app is pinned at before its first Play release, for the log. */
function pinnedNow(app: PlayAppName): string {
	const versions = BEFORE_PLAY[app]()
		.filter((p) => p.source.kind !== 'play')
		.map((p) => `${p.version} from ${p.source.kind === 'apkmirror' ? 'APKMirror' : p.source.kind}`);
	return [...new Set(versions)].join(', ') || 'nothing';
}

async function update(values: { 'dry-run'?: boolean; 'download-only'?: boolean; only?: string[]; ref?: string; keep?: string }) {
	const only = (values.only ?? []) as PlayAppName[];
	for (const name of only) if (!Object.hasOwn(PLAY_APPS, name)) throw Error(`--only ${name}: the apps are ${Object.keys(PLAY_APPS).join(', ')}`);
	const apps = (Object.keys(PLAY_APPS) as PlayAppName[]).filter((a) => !only.length || only.includes(a));
	const play = new Play(log);
	const mirror = await publicUrl();
	const planned: Planned[] = [];
	let failed = 0;
	for (const app of apps) {
		const { package: pkg, profile, track } = PLAY_APPS[app];
		try {
			const published = wanted(app, await play.latest(pkg, profile, track));
			const decision = decide(app, published, PLAY_RELEASES);
			const missing: PinFile[] = [];
			if (decision.kind === 'current' && mirror)
				for (const file of decision.release.files) if (!(await mirrored(mirror, file))) missing.push(file);
			const entry = { app, published, decision, missing };
			planned.push(entry);
			log(describe(entry));
		} catch (error) {
			failed++;
			console.error(`FAILED ${PLAY_APPS[app].what}: ${messageOf(error)}`);
		}
	}
	if (!mirror) log('No mirror address (MYBICOCCA_APK_MIRROR, R2_PUBLIC_URL or the repository\'s variables): the pinned releases were not checked on it');
	const work = planned.filter((p) => p.decision.kind === 'newer' || p.missing.length);
	if (values['dry-run'] || !work.length) {
		log(values['dry-run'] ? 'Dry run: nothing downloaded, stored or written.' : 'Every Play pin is current.');
		if (failed) process.exitCode = 1;
		return;
	}

	// Decided before anything is downloaded: a route that cannot work fails first.
	const store = r2();
	const route: Route | undefined = values['download-only']
		? undefined
		: store
			? directRoute(store)
			: await githubRoute(values.ref ? { ref: values.ref } : {});
	if (route) log(`Storing ${route.describe}`);

	const staging = values.keep ? resolve(values.keep) : await mkdtemp(join(tmpdir(), 'mybicocca-play-'));
	const added: PlayRelease[] = [];
	const uploads: Upload[] = [];
	try {
		for (const { app, published, decision, missing } of work) {
			const { package: pkg, profile, what } = PLAY_APPS[app];
			try {
				const versionCode = decision.kind === 'current' ? decision.release.versionCode : published.version.code;
				const versionName = decision.kind === 'current' ? decision.release.versionName : published.version.name;
				const dir = join(staging, `${app}-${versionCode}`);
				await rm(dir, { recursive: true, force: true });
				await mkdir(dir, { recursive: true });
				log(`Downloading ${what} ${versionName} (${versionCode}) from Google Play`);
				const files = await play.download(pkg, profile, versionCode, dir, (name) => playFile(app, versionName, name));
				const manifest = await checkManifest(app, versionCode, files[0].path);
				if (decision.kind === 'current') {
					// The pinned release again, for the files the mirror lacks: the pins decide.
					for (const file of missing) {
						const got = files.find((f) => f.name === file.name);
						if (got?.sha256 !== file.sha256)
							throw Error(`${what} ${versionName}: Google Play now delivers ${file.name} with SHA-256 ${got?.sha256 ?? 'none'}, pinned ${file.sha256}`);
						uploads.push({ path: got.path, sha256: got.sha256, size: got.size });
					}
					continue;
				}
				if (manifest.versionName !== versionName) throw Error(`${what}: the base APK is ${manifest.versionName}, Google Play said ${versionName}`);
				const lowest = lowestApi(app);
				if (manifest.minSdk > lowest)
					throw Error(
						`${what} ${versionName} (${versionCode}) needs API ${manifest.minSdk}; the matrix installs it on API ${lowest}: ` +
							'pin a build variant for older levels (PLAY_APPS in devices/android/pins.ts)'
					);
				const release: PlayRelease = {
					app,
					versionCode,
					versionName,
					minSdk: manifest.minSdk,
					files: files.map((f) => ({ name: f.name, sha256: f.sha256, size: f.size, file: playFile(app, versionName, f.name) }))
				};
				playPin(release);
				added.push(release);
				for (const f of files) if (!mirror || !(await mirrored(mirror, f))) uploads.push({ path: f.path, sha256: f.sha256, size: f.size });
			} catch (error) {
				failed++;
				console.error(`FAILED ${what}: ${messageOf(error)}`);
			}
		}
		const next = nextReleases(PLAY_RELEASES, added, askedMajors());
		if (!route) {
			log(`Downloaded into ${staging}. The pins it would write:\n${renderReleases(next)}`);
		} else {
			if (uploads.length) await route.store(uploads, log);
			if (added.length) {
				writeFileSync(PINS_FILE, withReleases(readFileSync(PINS_FILE, 'utf8'), next));
				log(`Wrote ${added.map((r) => `${PLAY_APPS[r.app].what} ${r.versionName}`).join(', ')} into src/devices/android/pins.ts`);
				const samsung = added.find((r) => r.app === 'samsung');
				if (samsung) {
					const config = readFileSync(CONFIG_PINS_FILE, 'utf8');
					const changed = withSamsungCurrent(config, majorOf(samsung.versionName));
					if (changed !== config) {
						writeFileSync(CONFIG_PINS_FILE, changed);
						log(`Set SAMSUNG_CURRENT to ${majorOf(samsung.versionName)} in src/config/pins.ts`);
					}
				}
				log('Commit the pins (npm test checks them).');
			}
		}
	} finally {
		if (!values.keep) await rm(staging, { recursive: true, force: true });
	}
	if (failed) process.exitCode = 1;
}

/** Every pinned APKMirror and Play file the mirror lacks, stored straight to R2. */
async function mirrorMissing() {
	const r2env = r2Env(process.env);
	if (!r2env.ok) throw Error(`R2 is not configured: ${r2env.missing.join(', ')}`);
	const store = R2Store.fromEnv(r2env.env);
	const route = directRoute(store);
	const { MYBICOCCA_CACHE: cache } = Env.pick({ MYBICOCCA_CACHE: true }).parse(process.env);
	const pins = allPins().filter((p) => p.source.kind === 'apkmirror' || p.source.kind === 'play');
	let failed = 0;
	for (const pin of pins) {
		try {
			// An APKMirror pin's size is unknown until downloaded: any whole answer will do here.
			const lacking: Array<{ sha256: string }> = [];
			for (const file of pin.files ?? [pin])
				if ('size' in file ? !(await mirrored(store.publicUrl, file)) : (await head(mirrorUrl(store.publicUrl, file.sha256))).status !== 200)
					lacking.push(file);
			if (!lacking.length) {
				log(`already there: ${pin.what}`);
				continue;
			}
			// From APKMirror or Google Play itself (no mirror), each hash checked.
			const paths = await fetchPin(pin, cache, () => {}, undefined);
			const uploads = await Promise.all(paths.map(async (path) => ({ path, sha256: await sha256Of(path), size: statSync(path).size })));
			await route.store(
				uploads.filter((u) => lacking.some((f) => f.sha256 === u.sha256)),
				log
			);
		} catch (error) {
			failed++;
			console.error(`FAILED ${pin.what}: ${messageOf(error)}`);
		}
	}
	console.log(`${pins.length - failed} of ${pins.length} APKMirror and Google Play pins mirrored`);
	if (failed) process.exitCode = 1;
}

/** The workflow's step: every APK of a folder, stored under its own hash. */
async function storeFolder(dir: string | undefined) {
	if (!dir || !existsSync(dir)) throw Error('Usage: node src/cli/mirror.ts store <dir>');
	const r2env = r2Env(process.env);
	if (!r2env.ok) throw Error(`R2 is not configured: ${r2env.missing.join(', ')}`);
	const names = (await readdir(dir)).filter((f) => f.endsWith('.apk'));
	if (!names.length) throw Error(`${dir} holds no .apk`);
	const uploads = await Promise.all(
		names.map(async (name) => {
			const path = join(dir, name);
			return { path, sha256: await sha256Of(path), size: statSync(path).size };
		})
	);
	await directRoute(R2Store.fromEnv(r2env.env)).store(uploads, log);
	log(`${uploads.length} files stored and served`);
}

if (import.meta.main) {
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		options: {
			'dry-run': { type: 'boolean' },
			'download-only': { type: 'boolean' },
			only: { type: 'string', multiple: true },
			ref: { type: 'string' },
			keep: { type: 'string' }
		}
	});
	const [command, dir] = positionals;
	try {
		if (command === 'update') await update(values);
		else if (command === 'store') await storeFolder(dir);
		else if (command === undefined) await mirrorMissing();
		else {
			console.error(
				'Usage: node src/cli/mirror.ts [update [--dry-run] [--download-only] [--only <app>]… [--ref <branch>] [--keep <dir>] | store <dir>]'
			);
			process.exitCode = 2;
		}
	} catch (error) {
		console.error(messageOf(error));
		process.exitCode = 1;
	}
}
