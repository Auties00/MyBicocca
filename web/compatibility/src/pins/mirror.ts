// The R2 mirror of the Android pins the jobs cannot download themselves, and the Google Play pins it
// holds (src/cli/mirror.ts runs these from a person's machine):
// - which Play release each app is pinned at, and what Google Play's newer answer changes (`decide`,
//   `nextReleases`);
// - the pins file's Play block, written back once the files are on the mirror (`withReleases`);
// - the two ways a file reaches R2: with the R2 keys (`directRoute`), or through GitHub (`githubRoute`):
//   a draft release holding the files, the APK mirror workflow storing them with the repository's
//   R2 secrets, the draft deleted. Either way each file is stored under its SHA-256, written once,
//   and the public address must then serve it at its size.
import { execFile } from 'node:child_process';
import { basename } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { mirrorKey, mirrorUrl } from '../devices/android/download.ts';
import { PLAY_APPS, majorOf, type PlayApp, type PlayAppName, type PlayRelease } from '../devices/android/pins.ts';
import { messageOf } from '../errors.ts';
import type { R2Store } from '../publish/store.ts';
import type { Published } from './play/release.ts';

/** The markers around the Play block of src/devices/android/pins.ts. */
export const BEGIN = '// <play-releases>';
export const END = '// </play-releases>';

/** The manual workflow that stores a draft release's APKs in R2 (.github/workflows). */
export const MIRROR_WORKFLOW = 'web-compatibility-apk-mirror.yml';

/** The Trichrome library a Chrome or WebView build may be linked against, as Google Play names it. */
const TRICHROME = 'com.google.android.trichromelibrary';

// ---------------------------------------------------------------------------------------------
// Deciding

/**
 * The release asked of Google Play: the one it publishes to the profile, or, for an app pinned at a
 * build variant (PlayApp.variant), the same release's build of that variant.
 */
export function wanted(app: PlayAppName, published: Published): Published {
	const own: PlayApp = PLAY_APPS[app];
	if (own.variant === undefined) return published;
	const code = Math.floor(published.version.code / 100) * 100 + own.variant;
	return { ...published, version: { ...published.version, code } };
}

export type Decision =
	/** The pinned release is Google Play's (or newer than its answer to this account). */
	| { kind: 'current'; release: PlayRelease }
	/** Google Play publishes a newer release: `replaces` is the Play release it takes the place of. */
	| { kind: 'newer'; replaces?: PlayRelease };

/**
 * What Google Play's answer means for an app's pins. A release pinned by major is compared with the
 * pinned release of the same major. Google Play must name the version, and no Trichrome library
 * among the dependencies: pins.ts would have to pin it as the build's `needs`, which nothing does.
 */
export function decide(app: PlayAppName, published: Published, pinned: readonly PlayRelease[]): Decision {
	const { what, package: pkg } = PLAY_APPS[app];
	const { version } = published;
	if (!version.name) throw Error(`Google Play names no version for ${pkg} ${version.code}`);
	const trichrome = published.dependencies.find((d) => d.package.startsWith(TRICHROME));
	if (trichrome)
		throw Error(
			`${what} ${version.name} depends on ${trichrome.package} ${trichrome.versionCode ?? ''}: pins.ts must pin that library as its \`needs\` first`
		);
	const own = pinned.filter((r) => r.app === app);
	const same = 'byMajor' in PLAY_APPS[app] ? own.find((r) => majorOf(r.versionName) === majorOf(version.name)) : own[0];
	if (same && same.versionCode >= version.code) return { kind: 'current', release: same };
	return { kind: 'newer', ...(same ? { replaces: same } : {}) };
}

/**
 * The Play releases once `added` are pinned: each replaces its app's release (of its major, for an
 * app pinned by major). An app pinned by major keeps its releases from the lowest major the matrix
 * asks for (`asked`) on; older ones are dropped. In PLAY_APPS' order, then by versionCode.
 */
export function nextReleases(
	pinned: readonly PlayRelease[],
	added: readonly PlayRelease[],
	asked: Partial<Record<PlayAppName, readonly string[]>> = {}
): PlayRelease[] {
	const byMajor = (app: PlayAppName) => 'byMajor' in PLAY_APPS[app];
	const replaced = (r: PlayRelease) =>
		added.some((a) => a.app === r.app && (!byMajor(r.app) || majorOf(a.versionName) === majorOf(r.versionName)));
	const kept = pinned.filter((r) => !replaced(r));
	const all = [...kept, ...added].filter((r) => {
		const majors = asked[r.app];
		if (!byMajor(r.app) || !majors?.length) return true;
		return Number(majorOf(r.versionName)) >= Math.min(...majors.map(Number));
	});
	const order = Object.keys(PLAY_APPS);
	return all.sort((a, b) => order.indexOf(a.app) - order.indexOf(b.app) || a.versionCode - b.versionCode);
}

// ---------------------------------------------------------------------------------------------
// Writing the pins

const quote = (text: string) => `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** The Play block's declaration, as pins.ts holds it between BEGIN and END. */
export function renderReleases(releases: readonly PlayRelease[]): string {
	if (!releases.length) return 'export const PLAY_RELEASES: readonly PlayRelease[] = [];';
	const entries = releases.map((r) =>
		[
			'\t{',
			`\t\tapp: ${quote(r.app)},`,
			`\t\tversionCode: ${r.versionCode},`,
			`\t\tversionName: ${quote(r.versionName)},`,
			`\t\tminSdk: ${r.minSdk},`,
			'\t\tfiles: [',
			r.files
				.map((f) =>
					[
						'\t\t\t{',
						`\t\t\t\tname: ${quote(f.name)},`,
						`\t\t\t\tsha256: ${quote(f.sha256)},`,
						`\t\t\t\tsize: ${f.size},`,
						`\t\t\t\tfile: ${quote(f.file)}`,
						'\t\t\t}'
					].join('\n')
				)
				.join(',\n'),
			'\t\t]',
			'\t}'
		].join('\n')
	);
	return `export const PLAY_RELEASES: readonly PlayRelease[] = [\n${entries.join(',\n')}\n];`;
}

/** pins.ts with its Play block replaced. */
export function withReleases(source: string, releases: readonly PlayRelease[]): string {
	const begin = source.indexOf(BEGIN);
	const end = source.indexOf(END);
	if (begin < 0 || end < begin || source.indexOf(BEGIN, begin + 1) >= 0)
		throw Error(`pins.ts must hold one Play block, between ${BEGIN} and ${END}`);
	const from = source.indexOf('\n', begin) + 1;
	return source.slice(0, from) + renderReleases(releases) + '\n' + source.slice(end);
}

/** config/pins.ts with SAMSUNG_CURRENT set to `major`. */
export function withSamsungCurrent(source: string, major: string): string {
	const pattern = /^(export const SAMSUNG_CURRENT = )'[^']*';$/m;
	if (!pattern.test(source)) throw Error('config/pins.ts holds no SAMSUNG_CURRENT');
	return source.replace(pattern, `$1'${major}';`);
}

// ---------------------------------------------------------------------------------------------
// Storing

/** A file to store on the mirror, under its SHA-256. */
export interface Upload {
	path: string;
	sha256: string;
	size: number;
}

export interface Route {
	/** For the log: how the files reach R2. */
	describe: string;
	/** The mirror's public address, where the files are checked once stored. */
	publicUrl: string;
	store(files: readonly Upload[], log: (line: string) => void): Promise<void>;
}

/** Fetch's HEAD, for the tests to replace. */
export type Head = (url: string) => Promise<{ status: number; size?: number }>;

export const head: Head = async (url) => {
	const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(60_000) });
	const length = response.headers.get('content-length');
	return { status: response.status, ...(length !== null && /^\d+$/.test(length) ? { size: Number(length) } : {}) };
};

/** Whether the mirror serves a file whole, at its address by hash. */
export async function mirrored(publicUrl: string, file: { sha256: string; size: number }, ask: Head = head): Promise<boolean> {
	const answer = await ask(mirrorUrl(publicUrl, file.sha256));
	return answer.status === 200 && answer.size === file.size;
}

/** Fails unless the mirror serves every file at its size. */
export async function verify(publicUrl: string, files: readonly Upload[], ask: Head = head): Promise<void> {
	const wrong: string[] = [];
	for (const file of files) {
		const url = mirrorUrl(publicUrl, file.sha256);
		const answer = await ask(url);
		if (answer.status !== 200 || answer.size !== file.size)
			wrong.push(`${url} answers ${answer.status} with ${answer.size ?? 'no'} bytes, not ${file.size}`);
	}
	if (wrong.length) throw Error(`The mirror does not serve what was stored:\n${wrong.join('\n')}`);
}

/** With the R2 keys: each file uploaded in parts, written once. */
export function directRoute(store: Pick<R2Store, 'upload' | 'publicUrl'>, ask: Head = head): Route {
	return {
		describe: `straight to R2 (${store.publicUrl})`,
		publicUrl: store.publicUrl,
		async store(files, log) {
			for (const file of files) {
				const stored = await store.upload(mirrorKey(file.sha256), file.path);
				log(`${stored ? 'stored' : 'already there'}: ${basename(file.path)} → ${mirrorUrl(store.publicUrl, file.sha256)}`);
			}
			await verify(store.publicUrl, files, ask);
		}
	};
}

/** Runs gh with the person's own login; the tests replace it. */
export type Gh = (args: string[]) => Promise<string>;

export const gh: Gh = async (args) => {
	try {
		const { stdout } = await promisify(execFile)('gh', args, { maxBuffer: 16 * 1024 * 1024, timeout: 30 * 60_000 });
		return stdout;
	} catch (error) {
		const stderr = String((error as { stderr?: unknown }).stderr ?? '').trim();
		throw Error(`gh ${args.slice(0, 3).join(' ')}: ${stderr || messageOf(error)}`, { cause: error });
	}
};

export interface GithubOptions {
	/** `owner/name`; the repository of the working directory when absent. */
	repo?: string;
	/** The branch whose workflow runs; the default branch when absent. */
	ref?: string;
	/** The mirror's public address; the repository's variables when absent. */
	publicUrl?: string;
	/** How long the workflow may take. */
	timeoutMs?: number;
	/** The wait between two looks at the workflow's run. */
	pollMs?: number;
	ask?: Head;
	/** The draft release's tag; a fresh one when absent. */
	tag?: string;
}

/**
 * Without the R2 keys, through GitHub with the person's own gh login: the files go into a draft
 * release (seen only by the repository's writers), the APK mirror workflow downloads them and stores
 * them with the repository's R2 secrets, the public address is checked, and the draft is deleted.
 *
 * GitHub dispatches a workflow only once the default branch holds its file: until MIRROR_WORKFLOW is
 * merged into it, this route fails before uploading anything (and says to set the R2 keys instead).
 * `ref` then picks the branch whose version of the workflow and of mirror.ts runs.
 */
export async function githubRoute(options: GithubOptions = {}, run: Gh = gh): Promise<Route> {
	const repo = options.repo ?? (await run(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'])).trim();
	const ref = options.ref ?? (await run(['repo', 'view', repo, '--json', 'defaultBranchRef', '--jq', '.defaultBranchRef.name'])).trim();
	try {
		await run(['api', `repos/${repo}/actions/workflows/${MIRROR_WORKFLOW}`, '--jq', '.state']);
	} catch (error) {
		throw Error(
			`${repo} has no ${MIRROR_WORKFLOW} GitHub can dispatch (GitHub runs a manual workflow only once its default branch holds the file): ` +
				`set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET and R2_PUBLIC_URL to upload straight to R2 (${messageOf(error)})`,
			{ cause: error }
		);
	}
	let publicUrl = options.publicUrl;
	for (const name of ['R2_PUBLIC_URL', 'ANDROID_PREVIEW_PUBLIC_URL']) {
		if (publicUrl) break;
		publicUrl = (await run(['variable', 'get', name, '--repo', repo]).catch(() => '')).trim() || undefined;
	}
	if (!publicUrl) throw Error(`${repo} names no R2_PUBLIC_URL or ANDROID_PREVIEW_PUBLIC_URL variable: where would the files be checked?`);
	const mirror = publicUrl;
	const timeoutMs = options.timeoutMs ?? 30 * 60_000;
	const pollMs = options.pollMs ?? 10_000;
	return {
		describe: `through GitHub: a draft release of ${repo}, stored by ${MIRROR_WORKFLOW} on ${ref}`,
		publicUrl: mirror,
		async store(files, log) {
			const tag = options.tag ?? `apk-mirror-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`;
			log(`Uploading ${files.length} files to a draft release of ${repo} (${tag})`);
			await run([
				'release', 'create', tag, '--draft', '--repo', repo,
				'--title', `APK mirror upload ${tag}`,
				'--notes', `Files for ${MIRROR_WORKFLOW} to store in R2 (src/cli/mirror.ts); deleted once they are there.`,
				...files.map((f) => f.path)
			]);
			try {
				const started = Date.now();
				await run(['workflow', 'run', MIRROR_WORKFLOW, '--repo', repo, '--ref', ref, '-f', `tag=${tag}`]);
				log(`Started ${MIRROR_WORKFLOW} on ${ref}`);
				let id: string | undefined;
				while (!id) {
					if (Date.now() - started > timeoutMs) throw Error(`${MIRROR_WORKFLOW} never started a run for ${tag}`);
					await delay(pollMs);
					const runs = JSON.parse(
						await run(['run', 'list', '--repo', repo, '--workflow', MIRROR_WORKFLOW, '--event', 'workflow_dispatch', '--limit', '20', '--json', 'databaseId,displayTitle'])
					) as Array<{ databaseId: number; displayTitle: string }>;
					id = runs.find((r) => r.displayTitle.includes(tag))?.databaseId.toString();
				}
				const url = `https://github.com/${repo}/actions/runs/${id}`;
				log(`Waiting for ${url}`);
				for (;;) {
					const state = JSON.parse(await run(['run', 'view', id, '--repo', repo, '--json', 'status,conclusion'])) as {
						status: string;
						conclusion: string;
					};
					if (state.status === 'completed') {
						if (state.conclusion !== 'success') throw Error(`${url} ended: ${state.conclusion}`);
						break;
					}
					if (Date.now() - started > timeoutMs) throw Error(`${url} still runs after ${timeoutMs / 60_000} min`);
					await delay(pollMs);
				}
				await verify(mirror, files, options.ask);
			} finally {
				await run(['release', 'delete', tag, '--repo', repo, '--yes']).then(
					() => log(`Deleted the draft release ${tag}`),
					(error: unknown) => log(`The draft release ${tag} was not deleted: ${messageOf(error)} (delete it by hand)`)
				);
			}
		}
	};
}
