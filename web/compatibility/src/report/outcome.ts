// How a test ended, as data (contracts/outcome.ts), from what node:test said of it, the error it threw and what the
// scenario told besides.
import type { Test } from 'ctrf';
import { NeverRan, type ScenarioOutcome, type Told } from '../contracts/outcome.ts';
import { find, type Side, SuiteError } from '../core/errors.ts';

/** What of a test its outcome is made from. */
export interface Ended {
	status: Test['status'];
	message?: string;
	/** What a known red's own failure said: its `message` begins with why it is known. */
	said?: string;
	/** What was thrown. */
	error?: unknown;
	errorName?: string;
}

/** Undefined for a `todo` that no known red explains: the suite has none. */
export function outcomeOf(raw: Ended, facts: { side: Side; died: boolean; told?: Told }): ScenarioOutcome | undefined {
	const failure = () => ({
		side: facts.side,
		code: raw.error instanceof SuiteError ? raw.error.code : (raw.errorName ?? 'Error'),
		says: raw.said ?? raw.message ?? '',
		died: facts.died,
		findings: facts.told?.findings ?? []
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
