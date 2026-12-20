// `visual.json`: what the comparison of a pull request's pictures with main's found
// (src/publish/visual.ts), for the comment, the HTML report and the gate. It says one of:
// - `error`: the pictures were not compared, or the comparison failed (a fork's pull request, R2 not
//   configured, a target that takes pictures but left none, a baseline that cannot be read); the gate
//   fails, with the reason;
// - `skipped`: nothing to compare by design (not a pull request; no target takes pictures);
// - `pages`: the pages with a picture that differs or is new, each with all those pictures.
import { z } from 'zod';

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
