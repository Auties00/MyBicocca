// The pictures of the pages against main's, with @wdio/image-comparison-core (its pixelmatch engine,
// standalone: the pictures were taken by the suite, on the devices, and are compared here), and the
// approval of the pages that changed, which is a gate.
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
// one. The result, `visual.json`, says one of:
// - `error`: the pictures were not compared, or the comparison failed (a fork's pull request, R2 not
//   configured, a target that takes pictures but left none, a baseline that cannot be read); the gate
//   fails, with the reason;
// - `skipped`: nothing to compare by design (not a pull request; no target takes pictures);
// - `pages`: the pages with a picture that differs or is new, each with all those pictures.
//
// Approval. The comment lists each changed page once, with a checkbox. When the pages do not all fit,
// the first are listed and one more checkbox stands for the rest, in visual.json's order, with their
// count and a hash of their names in its hidden marker: ticking it approves exactly those pages.
// Ticking, in the bot's own comment (only people with write access can), approves. Each run, just
// before it writes the comment, reads the bot's comment again:
// - a page newly ticked is recorded in `approvals/pr-<n>.json` on R2 with the pictures that comment
//   showed (its run's `visual.json`), copied to `approvals/pr-<n>/<hash>/<key>`;
// - a page that comment listed and is unticked loses its approval (pages it did not list keep it);
// - a page stays ticked in the new comment while each of its differing pictures is within the diff's
//   own threshold of the approved picture (pixels, not bytes); otherwise it is listed unticked.
// The gate passes when every changed page in `visual.json` is ticked in the bot's comment of the same
// run. Approving is ticking, then re-running the gate job (src/publish/approve.ts does it on the
// comment's edit, once that workflow is on the default branch).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import compareImages from '@wdio/image-comparison-core/dist/pixelmatch/compareImages.js';
import { PNG } from 'pngjs';
import { z } from 'zod';
import type { JobResult } from './load.ts';
import { NOTICEABLE } from './pixels.ts';
import { Conflict, type R2Store, UNCACHED, keys } from './store.ts';

export { NOTICEABLE };

export interface Picture {
	/** `<target>/<configuration folder>/<file>`: the same on every run. */
	key: string;
	/** Its place in the reports folder, with `/`. */
	path: string;
	target: string;
	page: string;
	hash: string;
}

export const Change = z.object({
	key: z.string(),
	hash: z.string(),
	/** Its place in the reports folder. */
	path: z.string(),
	/** Share of pixels that differ, 0 to 1. */
	share: z.number(),
	otherSize: z.boolean(),
	/** The diff picture written to the reports folder. */
	diff: z.string().optional(),
	/** Main has no baseline for it: a new route or size, or a renamed file. */
	fresh: z.boolean().optional()
});
export type Change = z.infer<typeof Change>;

export const ChangedPage = z.object({
	page: z.string(),
	pictures: z.array(Change),
	/** The largest share of pixels that differ in any of its pictures (1 for another size). */
	worst: z.number(),
	targets: z.number()
});
export type ChangedPage = z.infer<typeof ChangedPage>;

/** `visual.json`: what the comparison found, for the comment and the gate. */
export const Appearance = z.object({
	/** The commit compared (the PR's head). */
	head: z.string().optional(),
	/** `<run id>/<attempt>` of the run that compared: the comment of the same run holds the ticks. */
	run: z.string().optional(),
	/** The main commit compared with. */
	base: z.string().optional(),
	compared: z.number(),
	/** Pictures main has no baseline for (each is in `pages`, as fresh). */
	unmatched: z.number(),
	pages: z.array(ChangedPage),
	/** Why there is nothing to compare by design: not a pull request, or no target takes pictures. */
	skipped: z.string().optional(),
	/** Why the pictures were not compared, or the comparison failed: the gate fails. */
	error: z.string().optional()
});
export type Appearance = z.infer<typeof Appearance>;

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

/** How different two pictures are; another size counts as entirely different. */
export async function difference(before: Buffer, after: Buffer) {
	const a = PNG.sync.read(before);
	const b = PNG.sync.read(after);
	if (a.width !== b.width || a.height !== b.height) return { share: 1, otherSize: true as const };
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

const parseJson = <T>(schema: z.ZodType<T>, body: Buffer) => schema.parse(JSON.parse(body.toString('utf8')));

/** The manifest of the main commit a pull request is compared with. */
export async function findBaselines(store: Pick<R2Store, 'get'>, baseSha?: string) {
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
			failed.push(`${picture.key}: ${(error as Error).message.split('\n')[0]}`);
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
export async function writeManifest(store: Pick<R2Store, 'get' | 'put'>, commit: { sha: string; run: string }, stored: string[], attempts = 4) {
	const key = `${keys.baselines(commit.sha)}/manifest.json`;
	for (let attempt = 1; ; attempt++) {
		const own = await store.get(key);
		const before = own ? parseJson(Manifest, own.body).pictures : ((await findBaselines(store))?.pictures ?? {});
		const manifest: Manifest = { sha: commit.sha, run: commit.run, pictures: { ...before, ...Object.fromEntries(stored.map((k) => [k, commit.sha])) } };
		try {
			await store.put(key, JSON.stringify(manifest), { ifMatch: own?.etag ?? null });
			return manifest;
		} catch (error) {
			if (!(error instanceof Conflict) || attempt >= attempts) throw error;
		}
	}
}

/**
 * Points `latest.json` at a commit unless it already points at a later one. `isAfter` tells commit
 * order (GitHub's compare, which needs `contents: read`); without it, the commits' times decide. When
 * the order cannot be told, it is not moved.
 */
export async function advanceLatest(
	store: Pick<R2Store, 'get' | 'put'>,
	commit: { sha: string; run: string; at: number },
	isAfter?: (earlier: string, later: string) => Promise<boolean>,
	attempts = 4
): Promise<{ moved: boolean; why?: string }> {
	for (let attempt = 1; ; attempt++) {
		const stored = await store.get(keys.latestBaselines);
		const previous = stored ? Latest.safeParse(JSON.parse(stored.body.toString('utf8'))).data : undefined;
		if (previous && previous.sha !== commit.sha) {
			let forward: boolean;
			try {
				forward = isAfter ? await isAfter(previous.sha, commit.sha) : (previous.at ?? 0) <= commit.at;
			} catch (error) {
				return { moved: false, why: `the commits’ order could not be told (${(error as Error).message})` };
			}
			if (!forward) return { moved: false, why: `latest.json already points to a later commit, ${previous.sha.slice(0, 7)}` };
		}
		try {
			await store.put(keys.latestBaselines, JSON.stringify(commit), { cacheControl: UNCACHED, ifMatch: stored?.etag ?? null });
			return { moved: true };
		} catch (error) {
			if (!(error instanceof Conflict) || attempt >= attempts) throw error;
		}
	}
}

// ── Approvals ────────────────────────────────────────────────────────────────────────────────────

/** The HTML report's anchor for a changed page's pictures. */
export const pageAnchor = (page: string) => 'v-' + page.replace(/[^\w-]+/g, '-');

/** The hidden marker after a changed page's checkbox. */
export const pageMarker = (page: string) => `<!-- visual-page ${encodeURIComponent(page)} -->`;
/** The hidden marker naming the run whose pictures the comment shows. */
export const runMarker = (run: string, head: string, count: number) => `<!-- visual-run ${run || '-'} ${head || '-'} ${count} -->`;
/** The hash of the pages the rest checkbox stands for, in their order. */
export const restHash = (pages: string[]) => createHash('sha256').update(pages.join('\n')).digest('hex').slice(0, 16);
/** The hidden marker of the rest checkbox: the pages from `from` on, their count and hash. */
export const restMarker = (from: number, pages: string[]) => `<!-- visual-rest ${from} ${pages.length} ${restHash(pages)} -->`;
const LINE = /^- \[([ xX])\] .*<!-- visual-page (\S+) -->\s*$/;
const REST = /^- \[([ xX])\] .*<!-- visual-rest (\d+) (\d+) ([0-9a-f]+) -->\s*$/;
const RUN = /<!-- visual-run (\S+) (\S+) (\d+) -->/;

/** The pages a comment lists, which are ticked, its rest checkbox, and the run whose pictures it shows. */
export function readApprovals(body: string | undefined) {
	const listed: { page: string; ticked: boolean }[] = [];
	let rest: { ticked: boolean; from: number; count: number; hash: string } | undefined;
	for (const line of (body ?? '').split(/\r?\n/)) {
		const m = line.match(LINE);
		if (m) listed.push({ page: decodeURIComponent(m[2]), ticked: m[1] !== ' ' });
		const r = line.match(REST);
		if (r) rest = { ticked: r[1] !== ' ', from: Number(r[2]), count: Number(r[3]), hash: r[4] };
	}
	const run = (body ?? '').match(RUN);
	return {
		listed,
		ticked: new Set(listed.filter((l) => l.ticked).map((l) => l.page)),
		...(rest ? { rest } : {}),
		...(run ? { run: run[1], head: run[2], total: Number(run[3]) } : {})
	};
}

/**
 * The pages a comment lists and which are ticked, its rest checkbox expanded with the pages of the
 * run it shows (visual.json's order). A rest whose count or hash does not match lists those pages
 * unticked: it approves nothing.
 */
export function expand(read: ReturnType<typeof readApprovals>, pages: string[] | undefined) {
	const listed = new Set(read.listed.map((l) => l.page));
	const ticked = new Set(read.ticked);
	if (read.rest && pages) {
		const rest = pages.slice(read.rest.from);
		const valid = rest.length === read.rest.count && restHash(rest) === read.rest.hash;
		for (const page of rest) {
			listed.add(page);
			if (valid && read.rest.ticked) ticked.add(page);
		}
	}
	return { listed, ticked };
}

export const Approvals = z.object({
	version: z.literal(1),
	pages: z.record(
		z.string(),
		z.object({
			/** The run whose comment was ticked. */
			run: z.string(),
			at: z.number(),
			/** By picture key: its hash and the R2 object of the picture approved. */
			pictures: z.record(z.string(), z.object({ hash: z.string(), object: z.string() }))
		})
	)
});
export type Approvals = z.infer<typeof Approvals>;

/**
 * Brings the PR's approvals up to date with the ticks in the bot's comment (read just before), and
 * says which changed pages of this run stay approved. Throws when R2 cannot be read or written: the
 * caller then lists every page unticked.
 */
export async function carryApprovals(input: {
	root: string;
	store: Pick<R2Store, 'get' | 'put'>;
	pr: number;
	seen: Appearance;
	comment: string | undefined;
	now?: number;
}) {
	const { root, store, pr, seen } = input;
	const read = readApprovals(input.comment);
	const notes: string[] = [];
	for (let attempt = 1; ; attempt++) {
		const stored = await store.get(keys.approvals(pr));
		const current: Approvals = stored ? parseJson(Approvals, stored.body) : { version: 1, pages: {} };
		const next: Approvals = structuredClone(current);
		// The pictures the ticked comment showed: its run's visual.json.
		const commented = read.run && read.run !== '-' && (read.rest || [...read.ticked].some((page) => !next.pages[page])) ? read.run : undefined;
		const shownFile = commented ? await store.get(`${keys.runs}/${commented}/visual.json`) : undefined;
		const before = shownFile ? parseJson(Appearance, shownFile.body) : undefined;
		if (commented && !before) notes.push(`The pictures run ${commented} showed are gone: its new ticks cannot be checked and are not taken.`);
		const { listed, ticked } = expand(read, before?.pages.map((p) => p.page));
		// Only what the comment listed and is unticked loses its approval.
		for (const page of Object.keys(next.pages)) if (listed.has(page) && !ticked.has(page)) delete next.pages[page];
		for (const page of [...ticked].filter((p) => !next.pages[p])) {
			const found = before?.pages.find((p) => p.page === page);
			if (!found || !commented) continue;
			const pictures: Approvals['pages'][string]['pictures'] = {};
			for (const change of found.pictures) {
				const source = await store.get(`${keys.runs}/${commented}/${change.path}`);
				if (!source) throw Error(`The picture ${change.key} that run ${commented} showed is gone`);
				const object = keys.approved(pr, change.hash, change.key);
				await store.put(object, source.body, { type: 'image/png', ifMatch: null }).catch((error: unknown) => {
					if (!(error instanceof Conflict)) throw error;
				});
				pictures[change.key] = { hash: change.hash, object };
			}
			next.pages[page] = { run: commented, at: input.now ?? Date.now(), pictures };
		}
		const approved = new Set<string>();
		for (const page of seen.pages) {
			const approval = next.pages[page.page];
			if (!approval) continue;
			let same = true;
			for (const change of page.pictures) {
				const was = approval.pictures[change.key];
				if (!was) same = false;
				else if (was.hash !== change.hash) {
					const object = await store.get(was.object);
					same = !!object && (await alike(object.body, readFileSync(join(root, change.path))));
				}
				if (!same) break;
			}
			if (same) approved.add(page.page);
			else {
				delete next.pages[page.page];
				notes.push(`${page.page} looks different from what was approved: its tick is cleared.`);
			}
		}
		if (JSON.stringify(next) === JSON.stringify(current)) return { approved, notes };
		try {
			await store.put(keys.approvals(pr), JSON.stringify(next), { cacheControl: UNCACHED, ifMatch: stored?.etag ?? null });
			return { approved, notes };
		} catch (error) {
			if (!(error instanceof Conflict) || attempt >= 4) throw error;
		}
	}
}

/**
 * Whether every changed page is approved: ticked in the bot's comment written by the same run as
 * `visual.json`. Fails closed: no visual.json, a failed comparison, or a comment of another run.
 */
export function approval(seen: Appearance | undefined, comment: string | undefined) {
	const fail = (message: string) => ({ ok: false, message, unapproved: [] as string[] });
	if (!seen) return fail('visual.json is missing: the pictures cannot be checked');
	if (seen.error) return fail(seen.error);
	if (seen.skipped) return { ok: true, message: `Nothing to compare: ${seen.skipped}`, unapproved: [] };
	if (!seen.pages.length) return { ok: true, message: 'No page looks different from main', unapproved: [] };
	if (comment === undefined) return fail('The bot’s comment is not there: the changed pages cannot be approved');
	const read = readApprovals(comment);
	if (read.run !== seen.run) return fail(`The bot’s comment shows run ${read.run ?? 'none'}, not this run (${seen.run ?? 'unknown'})`);
	const { ticked } = expand(read, seen.pages.map((p) => p.page));
	const unapproved = seen.pages.filter((p) => !ticked.has(p.page)).map((p) => p.page);
	return {
		ok: unapproved.length === 0,
		message: unapproved.length ? `${unapproved.length} of ${seen.pages.length} changed pages are not approved: ${unapproved.join(', ')}` : `All ${seen.pages.length} changed pages are approved`,
		unapproved
	};
}
