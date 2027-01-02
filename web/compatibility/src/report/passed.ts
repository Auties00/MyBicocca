// Whether a configuration passed, by the report it left: its process ends by it (cli/screen.ts), and so does the job.
import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';

const Finished = z.object({
	results: z.object({
		/** `other`: a scenario the job's stop cut short. */
		summary: z.object({ failed: z.literal(0), other: z.literal(0) }),
		/** Written once the last scenario ended: a report without it is a run that stopped early, which the page shows as that. */
		environment: z.object({ extra: z.object({ ended: z.number() }) })
	})
});

/** Whether the report is there, whole, finished, and names no failure. */
export function passed(file: string): boolean {
	if (!existsSync(file)) return false;
	try {
		return Finished.safeParse(JSON.parse(readFileSync(file, 'utf8'))).success;
	} catch {
		return false;
	}
}
