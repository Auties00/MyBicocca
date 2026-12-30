// How a test ended, as data (contracts/outcome.ts), from what node:test said of it, the error it threw and what the
// scenario told besides.
import type { Test } from 'ctrf';
import { NeverRan, type ScenarioOutcome, type Told } from '../contracts/outcome.ts';
import { find, messageOf, type Side, sideOf, SuiteError } from '../core/errors.ts';

/** What of a test its outcome is made from. */
export interface Ended {
	status: Test['status'];
	message?: string;
	/** What a known red's own failure said: its `message` begins with why it is known. */
	said?: string;
	/** What was thrown. */
	error?: unknown;
}

/** What is known of the test besides. */
interface Facts {
	/** The browser died or was started again after it. */
	died: boolean;
	timedOut?: boolean;
	cancelled?: boolean;
	told?: Told;
}

/**
 * Whose failure it is. What a check found wrong in the app stays the app's, whatever ended the scenario after it. Checks
 * the machine failed say nothing of what else ended it: that is judged by itself, and they alone are the machine's.
 */
function side(error: unknown, facts: Facts): Side {
	const found = facts.told?.findings ?? [];
	if (found.some((one) => !one.machine)) return 'product';
	if (found.length && facts.told?.endedBy === undefined) return 'infrastructure';
	return sideOf(facts.told?.endedBy ?? error, facts);
}

/** Undefined for a `todo` that no known red explains: the suite has none. */
export function outcomeOf(raw: Ended, facts: Facts): ScenarioOutcome | undefined {
	const failure = () => ({
		side: side(raw.error, facts),
		code: raw.error instanceof SuiteError ? raw.error.code : raw.error instanceof Error ? raw.error.name : 'Error',
		says: raw.said ?? raw.message ?? '',
		died: facts.died,
		findings: facts.told?.findings ?? [],
		...(facts.told?.endedBy !== undefined ? { endedBy: messageOf(facts.told.endedBy) } : {})
	});
	switch (raw.status) {
		case 'passed':
			return { state: 'passed' };
		case 'skipped':
			return { state: 'skipped', lacks: raw.message ?? '' };
		case 'other':
			return { state: 'interrupted' };
		case 'pending': {
			const known = facts.told?.known;
			return known && { state: 'known', failure: failure(), until: known.until, reason: known.reason, run: known.run };
		}
		case 'failed': {
			const never = find(raw.error, NeverRan);
			return never ? { state: 'not-run', cause: never.because } : { state: 'failed', failure: failure() };
		}
	}
}
