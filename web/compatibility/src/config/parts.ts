// Targets that run as several jobs, each a part of the scenarios, so that none comes near the 295
// minutes the suite may start scenarios in (web-compatibility-group.yml): what a job has not started by
// then fails as "Not run". The parts are one target: they are in one wave, the gate wants them all,
// and the report counts them once.
import type { Target } from './schema.ts';

/** A target as the jobs of its parts: each the target's own settings, seeded by its id. */
export function inParts<T extends { id: string }>(target: T, parts: number): (T & { part?: { index: number; of: number } })[] {
	if (parts < 2) return [target];
	return Array.from({ length: parts }, (_, i) => ({ ...target, id: `${target.id}-part${i + 1}`, part: { index: i + 1, of: parts } }));
}

/** A target's name without the number of its part. */
export const whole = (target: Pick<Target, 'id'>) => target.id.replace(/-part\d+$/, '');

/** The names of the targets some jobs are of, each once. */
export const wholes = (jobs: readonly Pick<Target, 'id'>[]) => [...new Set(jobs.map(whole))];
