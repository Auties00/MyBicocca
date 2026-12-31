import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { readPulls, readRuns, stateOf, UsedUp, type GitHub, type Run } from './github.ts';
import { Pulls } from './pulls.svelte.ts';

const HOUR = 3_600_000;
const MINUTE = 60_000;
const NOW = Date.UTC(2026, 11, 31, 10);

const run = (workflow: number, at: string, rest: Record<string, unknown>) => ({
	workflow_id: workflow,
	name: `Workflow ${workflow}`,
	created_at: `2026-12-31T${at}:00Z`,
	html_url: `https://example.org/${workflow}`,
	event: 'pull_request',
	status: 'completed',
	...rest
});

test('only the newest run of each workflow counts, worst first', () => {
	const runs = readRuns({
		workflow_runs: [
			run(1, '09:00', { conclusion: 'success' }),
			run(1, '08:00', { conclusion: 'failure' }),
			run(2, '08:00', { conclusion: 'success' }),
			run(2, '09:00', { conclusion: 'timed_out' }),
			run(3, '09:00', { conclusion: 'skipped' }),
			run(4, '09:00', { status: 'queued', conclusion: null }),
			run(5, '09:00', { conclusion: 'action_required' }),
			run(5, '09:30', { conclusion: 'skipped' }),
			run(6, '09:00', { conclusion: 'failure', event: 'push' })
		]
	});
	expect(runs.map((r) => [r.name.at(-1), r.state])).toEqual([
		['2', 'failed'],
		['5', 'waiting'],
		['4', 'running'],
		['1', 'passed'],
		['3', 'passed']
	]);
	expect(readRuns({ message: 'Not Found' })).toEqual([]);
});

test('one that failed says so while others still run, and nothing is said of no runs', () => {
	const of = (...states: Run['state'][]) =>
		stateOf(states.map((state) => ({ name: '', url: '', state })));
	expect(of('passed', 'running', 'failed')).toBe('failed');
	expect(of('passed', 'waiting', 'running')).toBe('running');
	expect(of('passed', 'stopped')).toBe('stopped');
	expect(of('passed')).toBe('passed');
	expect(of()).toBe('none');
});

test('a pull request is read without what is not needed', () => {
	const [pull] = readPulls([
		{
			number: 7,
			title: 'T',
			user: { login: 'ada' },
			draft: true,
			head: { ref: 'feat/x', sha: 'abc' },
			base: { ref: 'main' },
			updated_at: '2026-12-31T09:00:00Z',
			html_url: 'https://example.org/7',
			body: 'long'
		}
	]);
	expect(pull).toEqual({
		number: 7,
		title: 'T',
		author: 'ada',
		draft: true,
		branch: 'feat/x',
		base: 'main',
		sha: 'abc',
		updatedAtMs: NOW - HOUR,
		url: 'https://example.org/7'
	});
});

let asked: string[];
let left: number;
let states: Record<string, Run['state']>;
let stored: Map<string, string>;
let changedAt: number;

const pull = (number: number) => ({
	...readPulls([{ number, head: { sha: `s${number}` } }])[0],
	updatedAtMs: changedAt
});
const github: GitHub = {
	pulls: () => {
		asked.push('list');
		if (left === 0) return Promise.reject(new UsedUp(Date.now() + HOUR));
		return Promise.resolve({ pulls: [pull(1), pull(2)], budget: { left, untilMs: NOW + HOUR } });
	},
	runs: (sha) => {
		asked.push(sha);
		const runs = sha in states ? [{ name: 'CI', url: '', state: states[sha] }] : [];
		return Promise.resolve({ runs, budget: { left, untilMs: NOW + HOUR } });
	}
};
const store = {
	getItem: (key: string) => stored.get(key) ?? null,
	setItem: (key: string, value: string) => void stored.set(key, value)
};
const NO_PAGE = {
	page: null,
	links: [],
	parts: [],
	devices: null,
	missing: { android: [], web: [] }
};
const open = () =>
	new Pulls(
		github,
		(n, sha) => {
			asked.push(`page ${n} ${sha}`);
			return Promise.resolve(NO_PAGE);
		},
		store
	);
const looked = async (pulls: Pulls, options = {}) => {
	asked = [];
	await pulls.look(options);
	return asked;
};

beforeEach(() => {
	vi.useFakeTimers({ now: NOW });
	[asked, left, states, stored] = [[], 60, { s1: 'passed', s2: 'running' }, new Map()];
	changedAt = NOW - HOUR;
});
afterEach(() => void vi.useRealTimers());

test('the clock asks again for all that did not pass, as anyone may repeat or approve it', async () => {
	const pulls = open();
	expect(await looked(pulls)).toEqual(['list', 's1', 's2']);
	vi.advanceTimersByTime(2 * MINUTE);
	expect(await looked(pulls)).toEqual([]);
	expect(await looked(pulls, { asked: true })).toEqual(['list', 's2']);
	for (const state of ['failed', 'waiting', 'stopped'] as const) {
		states.s2 = state;
		vi.advanceTimersByTime(4 * MINUTE);
		expect(await looked(pulls)).toEqual(['list', 's2']);
	}
	states.s2 = 'passed';
	vi.advanceTimersByTime(4 * MINUTE);
	expect(await looked(pulls)).toEqual(['list', 's2']);
	vi.advanceTimersByTime(4 * MINUTE);
	expect(await looked(pulls)).toEqual(['list']);
	vi.advanceTimersByTime(46 * MINUTE);
	expect(await looked(pulls)).toEqual(['list', 's1', 's2']);
});

test('one without checks is asked about again while it is fresh, then only by a person', async () => {
	states = { s1: 'passed' };
	changedAt = NOW - 5 * MINUTE;
	const pulls = open();
	await pulls.look();
	vi.advanceTimersByTime(4 * MINUTE);
	expect(await looked(pulls)).toEqual(['list', 's2']);
	vi.advanceTimersByTime(8 * MINUTE);
	expect(await looked(pulls)).toEqual(['list']);
	expect(await looked(pulls, { asked: true })).toEqual(['list', 's2']);
});

test('finished checks are remembered after a reload', async () => {
	await open().look();
	expect(await looked(open())).toEqual(['list', 's2']);
	stored.set('mybicocca-admin-checks', '{"older":"version"}');
	expect(await looked(open())).toEqual(['list', 's1', 's2']);
});

test('two pages at once ask only once, and results again once a check is done', async () => {
	const pulls = open();
	asked = [];
	await Promise.all([pulls.look(), pulls.look({ pages: true })]);
	expect(asked).toEqual(['list', 's1', 's2', 'page 1 s1', 'page 2 s2']);
	expect(await looked(pulls, { pages: true })).toEqual([]);
	vi.advanceTimersByTime(4 * MINUTE);
	states.s2 = 'passed';
	expect(await looked(pulls, { pages: true })).toEqual(['list', 's2', 'page 2 s2']);
});

test('the clock slows down so that the requests last the hour', async () => {
	left = 21;
	const pulls = open();
	await pulls.look();
	// Three more times two, and 15 to spare.
	vi.advanceTimersByTime(19 * MINUTE);
	expect(await looked(pulls)).toEqual([]);
	vi.advanceTimersByTime(MINUTE);
	expect(await looked(pulls)).toEqual(['list', 's2']);
});

test('the last requests of the hour are left for a person, who is told once there are none', async () => {
	left = 15;
	const pulls = open();
	await pulls.look();
	vi.advanceTimersByTime(50 * MINUTE);
	expect(await looked(pulls)).toEqual([]);
	left = 0;
	expect(await looked(pulls, { asked: true })).toEqual(['list']);
	expect(pulls.problem).toMatch(/used up until \d\d:\d\d$/);
	expect(pulls.list).toHaveLength(2);
	left = 60;
	vi.advanceTimersByTime(HOUR);
	expect(await looked(pulls)).toEqual(['list', 's1', 's2']);
	expect(pulls.problem).toBeUndefined();
});
