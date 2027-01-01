/** What GitHub's public API tells of the project, read by the browser and without a key. */

const REPOSITORY = 'MyBicocca/MyBicocca';
const API = `https://api.github.com/repos/${REPOSITORY}`;

export const REPOSITORY_URL = `https://github.com/${REPOSITORY}`;

export interface Pull {
	number: number;
	title: string;
	author: string;
	draft: boolean;
	branch: string;
	/** The branch it goes into. */
	base: string;
	/** Its newest commit. */
	sha: string;
	updatedAtMs: number;
	url: string;
}

/** `waiting` is for someone to allow it, `stopped` before it was done. */
export type RunState = 'failed' | 'running' | 'waiting' | 'stopped' | 'passed';

export interface Run {
	name: string;
	state: RunState;
	url: string;
}

/** Too many requests from this address; more are answered from `untilMs` on. */
export class UsedUp extends Error {
	readonly untilMs: number;

	constructor(untilMs: number) {
		super('GitHub answers 60 requests an hour from one place, and they are used up');
		this.untilMs = untilMs;
	}
}

const record = (v: unknown) =>
	(typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
const text = (v: unknown) => (typeof v === 'string' ? v : '');

export function readPulls(body: unknown): Pull[] {
	if (!Array.isArray(body)) return [];
	return body.map(record).map((p) => ({
		number: Number(p.number),
		title: text(p.title),
		author: text(record(p.user).login),
		draft: p.draft === true,
		branch: text(record(p.head).ref),
		base: text(record(p.base).ref),
		sha: text(record(p.head).sha),
		updatedAtMs: Date.parse(text(p.updated_at)),
		url: text(p.html_url)
	}));
}

const CONCLUSIONS: Record<string, RunState> = {
	success: 'passed',
	neutral: 'passed',
	skipped: 'passed',
	cancelled: 'stopped',
	stale: 'stopped',
	action_required: 'waiting'
};

/** The newest run of each workflow, worst first. */
export function readRuns(body: unknown): Run[] {
	const all = record(body).workflow_runs;
	if (!Array.isArray(all)) return [];
	const newest = new Map<unknown, { at: number; run: Run }>();
	for (const r of all.map(record)) {
		// By hand is how the screenshots are retaken.
		if (r.event !== 'pull_request' && r.event !== 'workflow_dispatch') continue;
		// Closing a pull request runs some again, only to clean up.
		const at = r.conclusion === 'skipped' ? 0 : Date.parse(text(r.created_at));
		if (at <= (newest.get(r.workflow_id)?.at ?? -Infinity)) continue;
		const state =
			r.status === 'completed' ? (CONCLUSIONS[text(r.conclusion)] ?? 'failed') : 'running';
		newest.set(r.workflow_id, { at, run: { name: text(r.name), state, url: text(r.html_url) } });
	}
	return [...newest.values()]
		.map(({ run }) => run)
		.sort(
			(a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.name.localeCompare(b.name)
		);
}

const ORDER: RunState[] = ['failed', 'waiting', 'stopped', 'running', 'passed'];

/** How it stands altogether: the worst of them, but `running` until all are done unless one failed. */
export function stateOf(runs: readonly Run[]): RunState | 'none' {
	const has = (state: RunState) => runs.some((r) => r.state === state);
	return (['failed', 'running', 'waiting', 'stopped', 'passed'] as const).find(has) ?? 'none';
}

/** How many more requests GitHub answers, and when it starts to count anew. */
export interface Budget {
	left: number;
	untilMs: number;
}

async function get(path: string): Promise<{ body: unknown; budget: Budget }> {
	const response = await fetch(`${API}/${path}`, {
		headers: { Accept: 'application/vnd.github+json' }
	});
	const header = (name: string) => Number(response.headers.get(`X-RateLimit-${name}`) ?? NaN);
	const budget = { left: header('Remaining'), untilMs: header('Reset') * 1000 };
	if ((response.status === 403 || response.status === 429) && budget.left === 0)
		throw new UsedUp(budget.untilMs);
	if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
	return { body: await response.json(), budget };
}

export interface GitHub {
	/** The open ones, last changed first. */
	pulls: () => Promise<{ pulls: Pull[]; budget: Budget }>;
	/** What was run on a commit. */
	runs: (sha: string) => Promise<{ runs: Run[]; budget: Budget }>;
}

export const github: GitHub = {
	pulls: async () => {
		const { body, budget } = await get('pulls?state=open&sort=updated&direction=desc&per_page=50');
		return { pulls: readPulls(body), budget };
	},
	runs: async (sha) => {
		const { body, budget } = await get(`actions/runs?head_sha=${sha}&per_page=50`);
		return { runs: readRuns(body), budget };
	}
};

/** The names of all tags: each version of the Android app that was built has one. */
export async function tags(): Promise<string[]> {
	const { body } = await get('tags?per_page=100');
	return Array.isArray(body) ? body.map((tag) => text(record(tag).name)) : [];
}
