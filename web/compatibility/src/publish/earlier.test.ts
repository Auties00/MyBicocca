import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { describe, test } from 'node:test';
import { Target } from '../config/schema.ts';
import { KNOWN } from '../config/known.ts';
import { targets as matrix } from '../config/matrix.ts';
import { whole } from '../config/parts.ts';
import { PICTURES, SAME_FILES } from '../config/webFiles.ts';
import { type Earlier, MERGED_JOB, earlierOf, fetched, earlierRuns, filesOf, untested, withEarlier } from './earlier.ts';
import { gitHub, type Job } from './github.ts';

const sha = (n: number) => String(n).padStart(40, '0');
const desktop = (id: string, more: Record<string, unknown> = {}) => Target.parse({ kind: 'desktop', id, runner: 'ubuntu-24.04', browser: 'chrome', ...more });
const job = (id: string, conclusion: string | null = 'success', more: Partial<Job> = {}): Job => ({ name: `Linux / ${id}`, status: conclusion ? 'completed' : 'in_progress', conclusion, runner_name: 'GitHub Actions 1', completed_at: '2026-12-30T10:00:00Z', ...more });

interface FakeRun {
	id: number;
	/** The commit it tested (GitHub's `referenced_workflows`); its head is another. */
	tested?: string;
	jobs: Job[];
	attempt?: number;
	event?: string;
	/** The targets whose results it left; those of all its jobs unless said. */
	results?: string[];
}

/** GitHub: the workflow's runs with their jobs, and which files a commit has, a letter for each lot of files. */
function github(runs: FakeRun[], files: Record<string, string>, broken = false, version = files, pictures = files, parents: Record<string, string[]> = {}) {
	const asked: string[] = [];
	const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
		const path = String(input).replace('https://api.github.com', '');
		asked.push(path);
		if (broken) return new Response('no', { status: 403 });
		if (path === '/graphql') {
			const { query } = JSON.parse(String(init!.body)) as { query: string };
			const repository = Object.fromEntries(
				[...query.matchAll(/(\w+): object\(expression: "([0-9a-f]{40})(?::([^"]+))?"\)/g)].map(([, key, commit, file]) => {
					const lot = files[commit!];
					const inside = PICTURES.filter((p) => p.startsWith(`${file}/`)).map((p) => p.slice(file!.length + 1).split('/')[0]!);
					if (lot !== undefined && inside.length) return [key, { oid: `${lot}${pictures[commit!]}`, entries: [{ name: 'other', oid: lot }, ...inside.map((name) => ({ name, oid: pictures[commit!] }))] }];
					return [key, lot === undefined || (file && !SAME_FILES.includes(file)) ? null : { oid: file ? `${file.endsWith('version.properties') ? version[commit!] : lot} ${file}` : commit }];
				})
			);
			return Response.json({ data: { repository } });
		}
		const merge = /\/git\/commits\/(\w+)$/.exec(path)?.[1];
		if (merge) return parents[merge] ? Response.json({ parents: parents[merge].map((sha) => ({ sha })) }) : new Response('{}', { status: 404 });
		if (path.includes('/workflows/web-app.yml/runs?'))
			return Response.json({
				workflow_runs: runs.map((r) => ({
					id: r.id, event: r.event ?? 'pull_request', head_sha: `head${r.id}`, run_attempt: r.attempt ?? 1, created_at: '2026-12-30T00:00:00Z',
					referenced_workflows: r.tested ? [{ path: `o/r/.github/workflows/web-compatibility-prototypes.yml@${sha(99)}`, sha: sha(99) }, { path: `o/r/.github/workflows/web-compatibility-group.yml@${r.tested}`, sha: r.tested }] : []
				}))
			});
		const [, id, what] = /\/runs\/(\d+)\/(jobs|artifacts)/.exec(path)!;
		const run = runs.find((r) => String(r.id) === id)!;
		if (what === 'jobs') return Response.json({ jobs: run.jobs });
		return Response.json({ artifacts: (run.results ?? run.jobs.map((j) => j.name.split(' / ')[1]!)).map((name, i) => ({ id: i, name: `report-${name}` })) });
	}) as typeof fetch;
	return { gh: gitHub({ GH_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, fetcher, [])!, asked };
}
const look = (runs: FakeRun[], files: Record<string, string>, targets: Target[], more: { known?: boolean; run?: string } = {}) =>
	earlierRuns(github(runs, files).gh, { targets, sha: sha(1), run: more.run ?? '50', known: more.known ?? true, now: new Date('2026-12-30T12:00:00Z') });
const a = desktop('a');
const b = desktop('b');

describe('what earlier runs passed with the same files', () => {
	const same = { [sha(1)]: 'x', [sha(2)]: 'x', [sha(3)]: 'y' };

	test('a run whose tested commit has the same files stands with the targets it passed, and with no other', async () => {
		const runs = [{ id: 10, tested: sha(2), attempt: 2, jobs: [job('a'), job('b', 'failure'), { name: 'Prototypes / c', conclusion: 'success' }] }];
		assert.deepEqual(await look(runs, same, [a, b, desktop('c')]), [{ run: '10', attempt: '2', sha: 'head10', targets: { a: 'success' } }]);
	});

	test('one with other files, whose commit is gone, that calls no targets, or that is this run itself, does not', async () => {
		for (const [run, files] of [
			[{ id: 10, tested: sha(3), jobs: [job('a')] }, same],
			[{ id: 10, tested: sha(4), jobs: [job('a')] }, same],
			[{ id: 10, jobs: [job('a')] }, same],
			[{ id: 50, tested: sha(2), jobs: [job('a')] }, same],
			// This run's own commit cannot be read: nothing is the same as it.
			[{ id: 10, tested: sha(2), jobs: [job('a')] }, { [sha(2)]: 'x' }]
		] as [FakeRun, Record<string, string>][])
			assert.deepEqual(await look([run], files, [a]), [], JSON.stringify(run));
	});

	test('one file that differs makes other files; a file missing in both does not', async () => {
		const { gh } = github([], { [sha(1)]: 'x', [sha(2)]: 'x', [sha(3)]: 'y' });
		const files = await filesOf(gh, [sha(1), sha(2), sha(3), 'main; drop']);
		assert.equal(files.size, 3, 'only whole commit names are asked about');
		assert.ok(files.get(sha(1)) === files.get(sha(2)) && files.get(sha(1)) !== files.get(sha(3)));
		const versions = await filesOf(github([], same, false, { [sha(1)]: '1.0', [sha(2)]: '1.1' }).gh, [sha(1), sha(2)]);
		assert.notEqual(versions.get(sha(1)), versions.get(sha(2)), 'the version the app shows');
	});

	test('the pictures of the app’s screens are no files of the app: others make no other files', async () => {
		const { gh } = github([], same, false, same, { [sha(1)]: 'before', [sha(2)]: 'after', [sha(3)]: 'before' });
		const files = await filesOf(gh, [sha(1), sha(2), sha(3)]);
		assert.equal(files.get(sha(1)), files.get(sha(2)));
		assert.notEqual(files.get(sha(1)), files.get(sha(3)), 'what lies beside them counts');
		const folder = new URL('../../../apps/consumer/tools/screenshots/', import.meta.url);
		assert.deepEqual([...PICTURES], readdirSync(folder, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => `web/apps/consumer/tools/screenshots/${e.name}`), 'every language');
	});

	test('a run of the branch merged with its base stands with the files of that merge, and only when GitHub knows it as one', async () => {
		// The branch (4) lacks what the base got meanwhile; merged (2) it has the files looked for.
		const files = { ...same, [sha(4)]: 'y' };
		const run = (name: string, more: Partial<FakeRun> = {}): FakeRun => ({ id: 10, event: 'workflow_dispatch', tested: sha(4), jobs: [job('a'), { name, conclusion: 'success' }], results: ['a'], ...more });
		const found = async (r: FakeRun, parents: Record<string, string[]>, wanted: Record<string, string> = files) =>
			(await earlierRuns(github([r], wanted, false, wanted, wanted, parents).gh, { targets: [a], sha: sha(1), run: '50', known: true, now: new Date('2026-12-30T12:00:00Z') })).length;
		const named = MERGED_JOB + sha(2);
		assert.equal(await found(run(named), { [sha(2)]: [sha(9), sha(4)] }), 1);
		for (const [why, parents] of Object.entries({ 'GitHub no longer has it': {}, 'the merge of another commit': { [sha(2)]: [sha(9), sha(8)] }, 'no merge': { [sha(2)]: [sha(4)] } })) assert.equal(await found(run(named), parents), 0, why);
		// The branch's own files were not tested as they are.
		const own = { [sha(1)]: 'x', [sha(2)]: 'y', [sha(4)]: 'x' };
		assert.equal(await found(run(named), { [sha(2)]: [sha(9), sha(4)] }, own), 0);
		assert.equal(await found(run(`${MERGED_JOB}main`), {}, own), 0, 'a name that is no commit');
		assert.equal(await found(run('Prototypes / c'), {}, own), 1, 'without that job the branch was tested as it is');
		assert.equal(await found(run(MERGED_JOB, { jobs: [job('a'), { name: MERGED_JOB, conclusion: 'skipped' }] }), {}, own), 1, 'nor with it skipped');
	});

	test('a job that did not pass stands for nothing: failed, cancelled, skipped, still going, or never taken by a machine', async () => {
		for (const own of [job('a', 'failure'), job('a', 'cancelled'), job('a', 'skipped'), job('a', 'timed_out'), job('a', null), job('a', 'cancelled', { runner_name: '' })])
			assert.deepEqual(await look([{ id: 10, tested: sha(2), jobs: [own] }], same, [a]), [], JSON.stringify(own));
	});

	test('one that passed without leaving its results stands for nothing either: the page would have none', async () => {
		assert.deepEqual((await look([{ id: 10, tested: sha(2), jobs: [job('a'), job('b')], results: ['b'] }], same, [a, b])).map((e) => e.targets), [{ b: 'success' }]);
		assert.deepEqual(await look([{ id: 10, tested: sha(2), jobs: [job('a')], results: [] }], same, [desktop('a', { reportOnly: true })]), []);
	});

	test('one the gate asks nothing of stands however it ended, but only once it ran', async () => {
		const beta = desktop('a', { reportOnly: true });
		assert.deepEqual((await look([{ id: 10, tested: sha(2), jobs: [job('a', 'failure')] }], same, [beta]))[0]?.targets, { a: 'failure' });
		assert.deepEqual(await look([{ id: 10, tested: sha(2), jobs: [job('a', 'cancelled')] }], same, [beta]), []);
	});

	test('of several runs each target stands once, in the newest that passed it', async () => {
		const runs = [
			{ id: 10, tested: sha(2), jobs: [job('a'), job('b')] },
			{ id: 12, tested: sha(1), jobs: [job('a', 'failure'), job('b')] },
			{ id: 11, tested: sha(3), jobs: [job('a')] }
		];
		assert.deepEqual((await look(runs, same, [a, b])).map((e) => [e.run, Object.keys(e.targets)]), [['12', ['b']], ['10', ['a']]]);
	});

	test('a target with a known red stands for a pull request’s run, and is tested again for a release', async () => {
		const known = matrix.filter((t) => whole(t) === KNOWN[0]!.target);
		assert.ok(known.length);
		const runs = [{ id: 10, tested: sha(2), jobs: [job('a'), ...known.map((t) => ({ ...job(t.id), name: `Android 9 to 13 / ${t.id}` }))] }];
		const named = async (own: boolean) => Object.keys((await look(runs, same, [a, ...known], { known: own }))[0]!.targets).sort();
		assert.deepEqual(await named(true), ['a', ...known.map((t) => t.id)].sort());
		assert.deepEqual(await named(false), ['a']);
	});

	test('a browser fetched at run time stands for a day, a pinned one as long as its run is looked at', async () => {
		const old = Target.parse({ kind: 'old', id: 'chrome-91', runner: 'ubuntu-24.04', browser: 'chrome', old: 91, why: 'lowest' });
		const at = async (completed_at: string | null) => (await look([{ id: 10, tested: sha(2), jobs: [job('a', 'success', { completed_at }), job('chrome-91', 'success', { completed_at })] }], same, [a, old])).flatMap((e) => Object.keys(e.targets));
		assert.deepEqual(await at('2026-12-29T12:00:00Z'), ['a', 'chrome-91']);
		assert.deepEqual(await at('2026-12-29T11:59:59Z'), ['chrome-91']);
		assert.deepEqual(await at(null), ['chrome-91'], 'nobody says when');
		// Android's without a release named have the one of the emulator's image, which is as fixed as the image.
		for (const t of matrix) assert.equal(fetched(t), !('old' in t || 'version' in t || t.kind === 'android'), t.id);
	});

	test('runs older than twelve days are not looked at: their results are about to go', async () => {
		const { gh, asked } = github([], same);
		await earlierRuns(gh, { targets: [a], sha: sha(1), run: '50', known: true, now: new Date('2026-12-30T12:00:00Z') });
		assert.match(asked[0]!, /[?&]created=%3E%3D2026-12-18&/);
	});

	test('a failure under a quarantine stands while the quarantine holds, and not after', async () => {
		const quarantined = (expires: string) => desktop('a', { quarantine: { reason: 'a driver at fault', issue: 'https://github.com/o/r/issues/1', expires } });
		const runs = [{ id: 10, tested: sha(2), jobs: [job('a', 'failure')] }];
		assert.equal((await look(runs, same, [quarantined('2026-12-30')])).length, 1);
		assert.equal((await look(runs, same, [quarantined('2026-12-29')])).length, 0);
	});

	test('what cannot be asked is an error, for the matrix to run every target', async () => {
		const { gh } = github([], {}, true);
		await assert.rejects(earlierRuns(gh, { targets: [a], sha: sha(1), run: '50', known: true }), /GitHub answered 403/);
	});
});

test('the targets left, and the jobs of all: a run’s own job stands before an earlier one', () => {
	const earlier: Earlier[] = [{ run: '10', attempt: '1', sha: 'head10', targets: { a: 'success', b: 'success' } }];
	assert.deepEqual(untested([a, b, desktop('c')], earlier).map((t) => t.id), ['c']);
	const own = job('b', 'failure');
	const all = withEarlier([own], earlier, [a, b], 'https://github.com', 'o/r');
	assert.deepEqual(all.map((j) => [j.name, j.conclusion]), [['Linux / b', 'failure'], ['Linux / a', 'success']]);
	assert.equal(all[1]!.html_url, 'https://github.com/o/r/actions/runs/10/attempts/1');
	assert.deepEqual(earlierOf({ MYBICOCCA_EARLIER: JSON.stringify(earlier) }), earlier);
	assert.deepEqual([earlierOf({}), earlierOf({ MYBICOCCA_EARLIER: '' })], [[], []]);
	assert.throws(() => earlierOf({ MYBICOCCA_EARLIER: '[{"run":1}]' }));
});
