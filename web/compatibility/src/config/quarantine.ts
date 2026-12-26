import { z } from 'zod';
import { whole } from './parts.ts';
import { Quarantine, type Target } from './schema.ts';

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
 * The targets with their quarantine entries set, a target's in all its parts. Throws when an entry names no target or links
 * something other than a GitHub issue.
 */
export function quarantined(
	list: readonly Target[],
	entries: Readonly<Record<string, Quarantine>>
): Target[] {
	const out = list.map((t) => ({ ...t }));
	for (const [id, entry] of Object.entries(entries)) {
		const jobs = out.filter((t) => whole(t) === id);
		if (!jobs.length) throw Error(`Quarantine names no target: ${id}`);
		if (!/^https:\/\/github\.com\/[^/]+\/[^/]+\/issues\/\d+$/.test(entry.issue))
			throw Error(`Quarantine of ${id} links no GitHub issue: ${entry.issue}`);
		for (const job of jobs) job.quarantine = Quarantine.parse(entry);
	}
	return out;
}

