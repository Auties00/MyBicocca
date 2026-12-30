// How the gate counts a target whose job ended so: used by the gate, the report and the search for earlier runs.
import { expired } from '../config/quarantine.ts';
import type { Target } from '../config/schema.ts';

export type Outcome = 'passed' | 'failed' | 'quarantined' | 'report-only' | 'expired';

export interface Verdict {
	id: string;
	/** The job's conclusion, or `missing` when the run has no job for the target. */
	conclusion: string;
	outcome: Outcome;
	message: string;
}

/** `YYYY-MM-DD` in UTC. */
export const day = (date: Date) => date.toISOString().slice(0, 10);

/** Whether a target's quarantine holds on a day, by config's rule. */
export const holds = (target: Pick<Target, 'quarantine'>, today: string) => !!target.quarantine && !expired(target.quarantine, today);

/** Whether the gate asks nothing of a target, however its job ends: report only, or its quarantine holds. */
export const exempt = (target: Pick<Target, 'reportOnly' | 'quarantine'>, today: string) => target.reportOnly || holds(target, today);

/** How the gate counts a target whose job ended so. */
export function verdict(target: Target, conclusion: string, today: string): Verdict {
	const { id, quarantine } = target;
	if (conclusion === 'success') return { id, conclusion, outcome: 'passed', message: `${id} passed` };
	if (target.reportOnly) return { id, conclusion, outcome: 'report-only', message: `${id} ${conclusion}: report only, never fails the gate` };
	if (quarantine && holds(target, today))
		return { id, conclusion, outcome: 'quarantined', message: `${id} ${conclusion}: quarantined until ${quarantine.expires}: ${quarantine.reason} (${quarantine.issue})` };
	if (quarantine) return { id, conclusion, outcome: 'expired', message: `${id} ${conclusion}: its quarantine expired on ${quarantine.expires} (${quarantine.issue})` };
	return { id, conclusion, outcome: 'failed', message: `${id} ${conclusion}` };
}
