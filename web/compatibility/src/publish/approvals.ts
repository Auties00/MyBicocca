// The approval of the pages that look different from main's, which is a gate.
//
// The comment lists each changed page once, with a checkbox. When the pages do not all fit, the first
// are listed and one more checkbox stands for the rest, in visual.json's order, with their count and a
// hash of their names in its hidden marker: ticking it approves exactly those pages. Ticking, in the
// bot's own comment (only people with write access can), approves. Each run, just before it writes
// the comment, reads the bot's comment again:
// - a page newly ticked is recorded in `approvals/pr-<n>.json` on R2 with the pictures that comment
//   showed (its run's `visual.json`), copied to `approvals/pr-<n>/<hash>/<key>`;
// - a page that comment listed and is unticked loses its approval (pages it did not list keep it);
// - a page stays ticked in the new comment while each of its differing pictures is within the diff's
//   own threshold of the approved picture (pixels, not bytes); otherwise it is listed unticked.
// The gate passes when every changed page in `visual.json` is ticked in the bot's comment of the same
// run. Approving is ticking, then re-running the gate job, which src/publish/approve.ts does on each
// edit of the comment.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { Appearance } from './appearance.ts';
import { Conflict, type R2Store, UNCACHED, keys, parseJson, update } from './store.ts';
import { alike } from './visual.ts';

/** The HTML report's anchor for a changed page's pictures. */
export const pageAnchor = (page: string) => 'v-' + page.replace(/[^\w-]+/g, '-');

/** The hidden marker after a changed page's checkbox. */
export const pageMarker = (page: string) => `<!-- visual-page ${encodeURIComponent(page)} -->`;
/** The hidden marker naming the run whose pictures the comment shows. */
export const runMarker = (run: string, head: string, count: number) => `<!-- visual-run ${run || '-'} ${head || '-'} ${count} -->`;
/** The hash of the pages the rest checkbox stands for, in their order. */
const restHash = (pages: string[]) => createHash('sha256').update(pages.join('\n')).digest('hex').slice(0, 16);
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
	return update(
		store,
		keys.approvals(pr),
		async (stored) => {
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
			const body = JSON.stringify(next) === JSON.stringify(current) ? undefined : JSON.stringify(next);
			return { value: { approved, notes }, body };
		},
		{ cacheControl: UNCACHED }
	);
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
