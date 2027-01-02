// What the site keeps of a scenario: pages' error reports as they arrive, and lists that keep only
// their newest entries.
import { z } from 'zod';
import type { ErrorReport } from '../page/options.ts';

/**
 * An error report from a page, as src/page/errorLog.ts sends it, typed against `ErrorReport` so the two
 * cannot drift; `generation`, when the page echoes `__ciSetup.generation`, names the scenario of the
 * document that sent it. Lengths are clipped here rather than refused: a long error is still an error.
 */
export const Report: z.ZodType<ErrorReport & { generation?: number }> = z.object({
	kind: z.enum(['exception', 'rejection', 'console', 'setup', 'outside', 'left']),
	page: z.string(),
	message: z.string(),
	stack: z.string().optional(),
	at: z.number(),
	thrown: z.number().optional(),
	generation: z.number().int().optional()
});

export const clip = (text: string, length: number) =>
	text.length > length ? text.slice(0, length) + '…' : text;

/** Adds to a list that keeps only its newest entries. */
export function keep<T>(list: T[], entry: T, most: number) {
	list.push(entry);
	if (list.length > most) list.splice(0, list.length - most);
}

