import type { PullPart } from '@mybicocca/lab-server/protocol';
import { stateOf, type Pull, type Run, type RunState } from './github.ts';

const list = new Intl.ListFormat('en-GB', { type: 'conjunction' });

export const STATE_NAMES: Record<RunState | 'none', string> = {
	failed: 'Failed',
	running: 'Running',
	waiting: 'Waiting for approval',
	stopped: 'Stopped',
	passed: 'Passed',
	none: 'No checks'
};

const PASSED: Partial<Record<number, string>> = {
	1: 'The only check passed',
	2: 'Both checks passed'
};

/** "Web App and Landing Page failed", or how many passed. */
export function inWords(runs: readonly Run[]): string {
	const state = stateOf(runs);
	const names = list.format(runs.filter((r) => r.state === state).map((r) => r.name));
	switch (state) {
		case 'failed':
			return `${names} failed`;
		case 'running':
			return `${names} still running`;
		case 'waiting':
			return `${names} can start once someone approves`;
		case 'stopped':
			return `${names} stopped early`;
		case 'passed':
			return PASSED[runs.length] ?? `All ${runs.length} checks passed`;
		case 'none':
			return 'No checks ran';
	}
}

/** "2,952 tests passed", "3 of 40 tests failed", or just how it went. */
export function partInWords({ state, tests, failed }: PullPart): string {
	const all = `${tests.toLocaleString('en-GB')} ${tests === 1 ? 'test' : 'tests'}`;
	if (failed > 0) return `${failed} of ${all} failed`;
	if (tests > 0 && state === 'passed') return `${all} passed`;
	return { passed: 'Passed', failed: 'Failed', cancelled: 'Stopped', skipped: 'Skipped' }[state];
}

/** The pull request that this one builds on, if it isn't based on a branch of its own. */
export const below = (pull: Pull, all: readonly Pull[]): Pull | undefined =>
	all.find((p) => p.branch === pull.base);
