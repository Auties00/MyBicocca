import type { PullPage, PullPart } from '@mybicocca/lab-server/protocol';
import type { GitHub, Pull, Run, RunState } from './github.ts';
import { Pulls } from './pulls.svelte.ts';

const HOUR = 3_600_000;

const PULLS: [number, string, string, string, string, boolean, number, [string, RunState][]][] = [
	[
		31,
		'feat(map): show the way to a room',
		'ada',
		'feat/way-to-room',
		'main',
		false,
		0.4,
		[
			['Android CI', 'passed'],
			['Update Screenshots', 'failed'],
			['Web App', 'failed'],
			['Landing Page', 'passed']
		]
	],
	[
		30,
		'feat(map): floors in the way, and a very long title that goes on to say what else is in here',
		'grace',
		'feat/way-floors',
		'feat/way-to-room',
		true,
		3,
		[
			['Android CI', 'running'],
			['Web App', 'passed']
		]
	],
	[
		28,
		'fix(calendar): keep the chosen week',
		'edith',
		'fix/week',
		'main',
		false,
		26,
		[
			['Android CI', 'passed'],
			['Web App', 'passed'],
			['Landing Page', 'passed']
		]
	],
	[
		25,
		'chore: retake the screenshots',
		'ada',
		'chore/screens',
		'main',
		false,
		60,
		[
			['Android CI', 'waiting'],
			['Web App', 'stopped']
		]
	],
	[19, 'docs: how to write a test', 'joan', 'docs/tests', 'main', true, 400, []]
];

const URL = 'https://example.org';
const sha = (n: number) => `${n}`.repeat(10);
const run = (name: string, state: RunState): Run => ({ name, state, url: `${URL}/${name}` });
const demoPull = ([
	number,
	title,
	author,
	branch,
	base,
	draft,
	hours
]: (typeof PULLS)[number]): Pull => ({
	number,
	title,
	author,
	branch,
	base,
	draft,
	sha: sha(number),
	updatedAtMs: Date.now() - hours * HOUR,
	url: `${URL}/pull/${number}`
});

const budget = { left: 40, untilMs: Date.now() + HOUR };

const demoGitHub = (pulls: typeof PULLS): GitHub => ({
	pulls: () => Promise.resolve({ pulls: pulls.map(demoPull), budget }),
	runs: (of) => {
		const found = pulls.find(([n]) => sha(n) === of);
		const runs = (found?.[7] ?? []).map(([name, state]) => run(name, state));
		return Promise.resolve({ runs, budget });
	}
});

const part = (name: string, of: string, rest: Partial<PullPart> = {}): PullPart => ({
	name,
	state: 'passed',
	run: `${URL}/${of}`,
	tests: 0,
	failed: 0,
	causes: [],
	...rest
});

export const DEMO_RUNS = PULLS[0][7].map(([name, state]) => run(name, state));

export const DEMO_PAGE: PullPage = {
	page: `${URL}/checks/31`,
	links: [
		{ what: 'web', url: URL, sha: sha(31) },
		{ what: 'web-demo', url: URL, sha: sha(31) },
		{ what: 'android', url: URL, sha: sha(31), size: '110 MiB' },
		{ what: 'android-demo', url: URL, sha: sha(31), size: '109 MiB' },
		{ what: 'landing', url: URL, sha: sha(31) }
	],
	parts: [
		part('Unit tests, demo check and APKs built', 'Android CI', { tests: 2140 }),
		part('Tests on the emulator', 'Android CI', { tests: 96 }),
		part('APKs published', 'Android CI'),
		part('Lint, types, unit and page tests, build', 'Web App', {
			state: 'failed',
			tests: 812,
			failed: 4,
			causes: [
				{
					cause: 'expected the list to have 3 rooms but got 2',
					count: 3,
					test: 'the way to a room > skips closed floors'
				},
				{ cause: 'Timed out after 20 s', count: 1, test: 'the way to a room > opens from search' }
			]
		}),
		part('Update Screenshots', 'Update Screenshots', { state: 'failed' })
	],
	devices: {
		run: `${URL}/Web App`,
		all: 120,
		passed: 111,
		failed: 7,
		problems: [
			{ title: 'The map is wider than the screen', devices: 5 },
			{ title: 'A button is hidden behind the keyboard', devices: 1 },
			// Told apart only by details that the short title leaves out.
			{ title: 'A button is hidden behind the keyboard', devices: 1 }
		],
		more: 1
	},
	missing: { android: ['way-to-room', 'way-floors'], web: ['way-to-room'] }
};

const demoPage = (pull: number): Promise<PullPage> => {
	const { links } = DEMO_PAGE;
	const nothing = { parts: [], devices: null, missing: { android: [], web: [] } };
	if (pull === 31) return Promise.resolve(DEMO_PAGE);
	if (pull < 26) return Promise.resolve({ page: null, links: [], ...nothing });
	return Promise.resolve({
		page: `${URL}/checks/${pull}`,
		links: links.map((l) => ({ ...l, sha: sha(l.what === 'landing' ? 1 : pull) })),
		...nothing
	});
};

/** Invented pull requests, for previews. */
export const demoPulls = ({ none = false, fails = false } = {}): Pulls =>
	new Pulls(
		fails
			? { ...demoGitHub([]), pulls: () => Promise.reject(new Error('GitHub answered 500')) }
			: demoGitHub(none ? [] : PULLS),
		demoPage,
		undefined
	);
