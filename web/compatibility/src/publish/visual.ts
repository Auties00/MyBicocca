// The pictures of the pages against main's, with @wdio/image-comparison-core (its pixelmatch engine,
// standalone: the pictures were taken by the suite, on the devices, and are compared here).
//
// Pictures. The suite leaves a configuration's pictures in `pictures/` next to its CTRF report, as
// PNG files named after the page and size (`grades-1280x800.png`). A picture's key is
// `<target>/<configuration folder>/<file>`; its page is the file name without the size.
//
// Baselines (main, `--reference`). From a run that finished (no target missing or cancelled), the
// pictures of every job that passed become the commit's baselines; the commit's manifest also keeps,
// for every other picture, the commit it was last stored from, so one failing job does not leave its
// pictures without a baseline. `latest.json` points at the newest such commit and only moves forward.
//
// Comparison (pull requests). Each picture is compared with its baseline in the manifest of the PR's
// base commit, or of the latest when the base has none. A picture with no baseline (a new route or
// size, a renamed file, main with no baselines yet) is `fresh`: its page needs a tick like a changed
// one (src/publish/approvals.ts). The result is `visual.json` (src/publish/appearance.ts).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import compareImages from '@wdio/image-comparison-core/dist/pixelmatch/compareImages.js';
import { PNG } from 'pngjs';
import { z } from 'zod';
import { firstLine, messageOf } from '../errors.ts';
import type { Appearance, Change, ChangedPage } from './appearance.ts';
import type { JobResult } from './load.ts';
import { NOTICEABLE } from '../suite/pixels.ts';
import { type R2Store, UNCACHED, keys, parseJson, update } from './store.ts';

export interface Picture {
	/** `<target>/<configuration folder>/<file>`: the same on every run. */
	key: string;
	/** Its place in the reports folder, with `/`. */
	path: string;
	target: string;
	page: string;
	hash: string;
}

/** A commit's baselines: each picture's key and the commit it was stored from. */
export const Manifest = z.object({ sha: z.string(), run: z.string().optional(), pictures: z.record(z.string(), z.string()) });
export type Manifest = z.infer<typeof Manifest>;
export const Latest = z.object({ sha: z.string(), run: z.string().optional(), at: z.number().optional() });

const hashOf = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);

/** The page a picture shows: its file name without the size. */
export function pageOf(key: string) {
	const file = key.slice(key.lastIndexOf('/') + 1).replace(/\.png$/i, '');
	return file.replace(/-\d+(x\d+)*$/, '') || file;
}

/** Every picture a run left, from the folders of its configurations. */
export function pictures(root: string, jobs: JobResult[]): Picture[] {
	const found: Picture[] = [];
	for (const job of jobs)
		for (const c of job.configurations) {
			const folder = join(root, c.dir, 'pictures');
			if (!existsSync(folder)) continue;
			const inner = c.dir === c.artifact ? '' : c.dir.slice(c.artifact.length + 1) + '/';
			const walk = (dir: string, prefix: string) => {
				for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
					if (entry.isDirectory()) walk(join(dir, entry.name), `${prefix}${entry.name}/`);
					else if (entry.name.toLowerCase().endsWith('.png')) {
						const key = `${job.id}/${inner}${prefix}${entry.name}`;
						found.push({ key, path: `${c.dir}/pictures/${prefix}${entry.name}`, target: job.id, page: pageOf(key), hash: hashOf(readFileSync(join(dir, entry.name))) });
					}
				}
			};
			walk(folder, '');
		}
	return found;
}

/**
 * How different two pictures are; another size counts as entirely different. Anti-aliased pixels do
 * not count, since text is never drawn twice in exactly the same way.
 */
export async function difference(before: Buffer, after: Buffer) {
	const a = PNG.sync.read(before);
	const b = PNG.sync.read(after);
	if (a.width !== b.width || a.height !== b.height) return { share: 1, otherSize: true as const };
	// The package has no exports map: its comparison is reached by its path, at the exact pinned version.
	const result = await compareImages(before, after, { ignore: ['antialiasing'] });
	return { share: result.rawMisMatchPercentage / 100, otherSize: false as const, diff: () => result.getBuffer() };
}

/** Whether two pictures look the same, by the diff's own threshold. */
export const alike = async (a: Buffer, b: Buffer) => (await difference(a, b)).share < NOTICEABLE;

/** Groups changed pictures by page, the pages most changed first. */
export function byPage(changed: (Change & { target?: string })[]): ChangedPage[] {
	const pages = new Map<string, Change[]>();
	for (const c of changed) pages.set(pageOf(c.key), [...(pages.get(pageOf(c.key)) ?? []), c]);
	return [...pages]
		.map(([page, list]) => ({
			page,
			pictures: list.sort((a, b) => b.share - a.share),
			worst: Math.max(...list.map((c) => c.share)),
			targets: new Set(list.map((c) => c.key.split('/')[0])).size
		}))
		.sort((a, b) => b.worst - a.worst || a.page.localeCompare(b.page));
}

/**
 * Compares each picture with its baseline; diffs of the changed ones go to `<root>/visual/`.
 * `baseline` answers undefined for a picture main does not have; it throws when it cannot tell.
 */
export async function compare(root: string, found: Picture[], baseline: (key: string) => Promise<Buffer | undefined>, base?: string): Promise<Appearance> {
	const changed: Change[] = [];
	let compared = 0;
	let unmatched = 0;
	for (const picture of found) {
		const before = await baseline(picture.key);
		if (!before) {
			unmatched++;
			changed.push({ key: picture.key, hash: picture.hash, path: picture.path, share: 1, otherSize: false, fresh: true });
			continue;
		}
		compared++;
		const result = await difference(before, readFileSync(join(root, picture.path)));
		if (result.share < NOTICEABLE) continue;
		const change: Change = { key: picture.key, hash: picture.hash, path: picture.path, share: result.share, otherSize: result.otherSize };
		if (!result.otherSize) {
			change.diff = `visual/${picture.key.replace(/\.png$/i, '')}.diff.png`;
			await mkdir(dirname(join(root, change.diff)), { recursive: true });
			await writeFile(join(root, change.diff), await result.diff());
		}
		changed.push(change);
	}
	return { ...(base ? { base } : {}), compared, unmatched, pages: byPage(changed) };
}

/** The manifest of the main commit a pull request is compared with. */
async function findBaselines(store: Pick<R2Store, 'get'>, baseSha?: string) {
	const manifest = async (sha: string) => {
		const stored = await store.get(`${keys.baselines(sha)}/manifest.json`);
		return stored ? parseJson(Manifest, stored.body) : undefined;
	};
	const own = baseSha ? await manifest(baseSha) : undefined;
	if (own) return own;
	const latest = await store.get(keys.latestBaselines);
	return latest ? manifest(parseJson(Latest, latest.body).sha) : undefined;
}

/** Compares a pull request's pictures with main's. Errors propagate: the caller fails closed. */
export async function appearance(root: string, jobs: JobResult[], store: Pick<R2Store, 'get'>, baseSha?: string): Promise<Appearance> {
	const found = pictures(root, jobs);
	const manifest = await findBaselines(store, baseSha);
	return compare(
		root,
		found,
		async (key) => {
			const from = manifest?.pictures[key];
			if (!from) return undefined;
			const stored = await store.get(`${keys.baselines(from)}/${key}`);
			if (!stored) throw Error(`The baseline ${key} of ${from.slice(0, 7)} is listed but missing`);
			return stored.body;
		},
		manifest?.sha
	);
}

/**
 * Stores a main commit's baselines from the jobs that passed, keeping in its manifest every other
 * picture of the latest baselines, then moves `latest.json` to it if it is later. The caller checks
 * that the run finished.
 */
export async function storeBaselines(
	root: string,
	jobs: JobResult[],
	store: Pick<R2Store, 'upload' | 'put' | 'get'>,
	commit: { sha: string; run: string; at: number },
	isAfter?: (earlier: string, later: string) => Promise<boolean>
) {
	const found = pictures(
		root,
		jobs.filter((j) => j.status === 'passed')
	);
	const stored: string[] = [];
	const failed: string[] = [];
	for (const picture of found) {
		try {
			await store.upload(`${keys.baselines(commit.sha)}/${picture.key}`, join(root, picture.path));
			stored.push(picture.key);
		} catch (error) {
			failed.push(`${picture.key}: ${firstLine(error)}`);
		}
	}
	let moved: { moved: boolean; why?: string } = { moved: false, why: 'nothing was stored' };
	if (stored.length) {
		await writeManifest(store, commit, stored);
		moved = await advanceLatest(store, commit, isAfter);
	}
	return { stored, failed, total: found.length, ...moved };
}

/**
 * Writes a commit's manifest: the pictures just stored, over what the commit's manifest already has
 * (an earlier attempt of the same run) or else the latest baselines. Conditional, re-read and merged
 * again on a race; a write that keeps losing throws.
 */
export async function writeManifest(store: Pick<R2Store, 'get' | 'put'>, commit: { sha: string; run: string }, stored: string[]) {
	return update(store, `${keys.baselines(commit.sha)}/manifest.json`, async (own) => {
		const before = own ? parseJson(Manifest, own.body).pictures : ((await findBaselines(store))?.pictures ?? {});
		const manifest: Manifest = { sha: commit.sha, run: commit.run, pictures: { ...before, ...Object.fromEntries(stored.map((k) => [k, commit.sha])) } };
		return { value: manifest, body: JSON.stringify(manifest) };
	});
}

/**
 * Points `latest.json` at a commit unless it already points at a later one. `isAfter` tells commit
 * order (GitHub's compare, which needs `contents: read`); without it, the commits' times decide. When
 * the order cannot be told, it is not moved.
 */
async function advanceLatest(
	store: Pick<R2Store, 'get' | 'put'>,
	commit: { sha: string; run: string; at: number },
	isAfter?: (earlier: string, later: string) => Promise<boolean>
) {
	return update<{ moved: boolean; why?: string }>(
		store,
		keys.latestBaselines,
		async (stored) => {
			const previous = stored ? Latest.safeParse(JSON.parse(stored.body.toString('utf8'))).data : undefined;
			if (previous && previous.sha !== commit.sha) {
				let forward: boolean;
				try {
					forward = isAfter ? await isAfter(previous.sha, commit.sha) : (previous.at ?? 0) <= commit.at;
				} catch (error) {
					return { value: { moved: false, why: `the commits’ order could not be told (${messageOf(error)})` } };
				}
				if (!forward) return { value: { moved: false, why: `latest.json already points to a later commit, ${previous.sha.slice(0, 7)}` } };
			}
			return { value: { moved: true }, body: JSON.stringify(commit) };
		},
		{ cacheControl: UNCACHED }
	);
}
