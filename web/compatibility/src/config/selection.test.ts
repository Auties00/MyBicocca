import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CALLER, GROUPS, groupOf } from './groups.ts';
import { targets } from './matrix.ts';
import { whole } from './parts.ts';
import { plan } from './plan.ts';
import type { Target } from './schema.ts';
import { provider } from './runners.ts';
import {
	BY_HAND,
	FAULT_SCENARIOS,
	FULL_GATE,
	FULL_RELEASE_RUN,
	FULL_RUN,
	FULL_WORKFLOW,
	JOINED,
	RELEASE_RUN,
	SMALL,
	dayOf,
	leftOut,
	outOfDate,
	pullRequestsOwn,
	select,
	selectionOf,
	smallSet
} from './selection.ts';

test('the full set is the whole matrix', () => {
	assert.deepEqual(select(targets, 'all'), { targets: [...targets], left: [], total: new Set(targets.map(whole)).size });
	assert.deepEqual([...new Set(targets.map(groupOf))].sort(), [...GROUPS].sort(), 'a group with nothing in it: its matrix would be empty');
});

// What the workflow file itself must hold to: the small set by itself, the full set and a release by hand.
const workflow = readFileSync(fileURLToPath(new URL('../../../../.github/workflows/web-app.yml', import.meta.url)), 'utf8').replaceAll('\r\n', '\n');
const blockOf = (job: string) => workflow.split(`\n  ${job}:\n`)[1]?.split(/\n  \w[\w-]*:\n/)[0] ?? '';
/** One key of a job, as written. */
const ofJob = (job: string, key: string) => new RegExp(`^    ${key}: (.*)$`, 'm').exec(blockOf(job))?.[1];

test('main releases only what a full set passed for: a push looks for one, the full set started by hand on main is one, and a full set can be released by hand with its failures named', () => {
	assert.equal(ofJob('release', 'needs'), '[verified, full-set, accepted]');
	// The status function is needed: without one GitHub skips the job when any before the gate was skipped.
	assert.equal(
		ofJob('release', 'if'),
		"${{ !cancelled() && github.ref == 'refs/heads/main' && ((github.event_name == 'push' && needs.verified.result == 'success' && needs.full-set.outputs.passed == 'true') || (github.event_name == 'workflow_dispatch' && inputs.selection == 'all' && inputs.release-when-passed && needs.verified.result == 'success') || (github.event_name == 'workflow_dispatch' && inputs.release && needs.accepted.result == 'success')) }}"
	);
	// The push's lookup, on a push to main only, after its own gate; none found is said, and not red.
	assert.equal(ofJob('full-set', 'if'), "${{ !cancelled() && needs.verified.result == 'success' && github.event_name == 'push' && github.ref == 'refs/heads/main' }}");
	assert.ok(blockOf('full-set').includes('\n        id: lookup\n') && blockOf('full-set').includes('\n        run: node src/cli/released.ts\n'));
	assert.ok(blockOf('full-set').includes('\n      passed: ${{ steps.lookup.outputs.passed }}\n'));
	// The release of a full set by hand: nothing else runs, and its check comes before the deploy.
	assert.equal(ofJob('accepted', 'if'), "github.event_name == 'workflow_dispatch' && inputs.release");
	assert.ok(blockOf('accepted').includes('\n          run-id: ${{ inputs.release }}\n') && blockOf('accepted').includes('\n          name: gate\n'));
	assert.ok(blockOf('accepted').includes('\n        run: node src/cli/released.ts --run "$RUN" --verdict full-set/gate.json\n'));
	assert.ok(blockOf('accepted').includes('\n          ACCEPTED: ${{ inputs.accepted }}\n'));
	assert.ok(ofJob('changes', 'if')!.endsWith(' && !inputs.release') && ofJob('verified', 'if')!.endsWith(' && !inputs.release'), 'nothing is built or tested');
	assert.ok(blockOf('release').includes('\n          run-id: ${{ inputs.release || github.run_id }}\n'), 'the build the full set tested');
	assert.ok(!blockOf('release').includes('released.ts'));
	// The gate keeps its verdict, failed or not, for that check.
	assert.ok(blockOf('verified').includes('node src/cli/gate.ts --visual visual.json --verdict gate.json'));
	assert.ok(/name: gate\n\s+path: web\/compatibility\/gate\.json\n/.test(blockOf('verified')));
	// A push has no inputs, and so runs the small set; a pull request too.
	assert.ok(workflow.includes("\n  MYBICOCCA_SELECTION: ${{ inputs.selection || 'small' }}\n"));
	const production = workflow.split(/\n(?=  \w[\w-]*:\n)/).filter((job) => /wrangler deploy|name: production/.test(job));
	assert.deepEqual(production.map((job) => job.trim().split(':')[0]), ['release']);
});

test('the report and the gate judge the small set of the matrix’s day, not their own', () => {
	assert.ok(blockOf('check').includes('\n      day: ${{ steps.coverage.outputs.day }}\n'));
	for (const job of ['report', 'verified']) assert.ok(blockOf(job).includes('\n      MYBICOCCA_SMALL_DAY: ${{ needs.check.outputs.day }}\n'), job);
	assert.equal(dayOf({ MYBICOCCA_SMALL_DAY: '2027-01-09' }), '2027-01-09');
	assert.match(dayOf({}), /^\d{4}-\d{2}-\d{2}$/);
	assert.throws(() => dayOf({ MYBICOCCA_SMALL_DAY: '9 Jan' }), /not a day/);
});

test('a release and a rollback wait for each other, and a rollback for nothing else', () => {
	const rollback = readFileSync(fileURLToPath(new URL('../../../../.github/workflows/web-app-rollback.yml', import.meta.url)), 'utf8').replaceAll('\r\n', '\n');
	assert.ok(blockOf('release').includes('\n    concurrency:\n      group: web-production\n      cancel-in-progress: false\n'));
	assert.ok(rollback.includes('\nconcurrency:\n  group: web-production\n  cancel-in-progress: false\n'));
});

test('the gate runs however the others ended, and needs every round of the matrix', () => {
	assert.equal(ofJob('verified', 'if'), "always() && github.event.action != 'closed' && !inputs.release");
	assert.equal(ofJob('verified', 'continue-on-error'), undefined, 'a red gate would count as passed');
	const jobs = [...workflow.matchAll(/^  (\w[\w-]*):$/gm)].map((m) => m[1]);
	const rounds = jobs.filter((job) => ofJob(job, 'uses') === './.github/workflows/web-compatibility-group.yml');
	assert.ok(rounds.length > 1);
	const needs = (job: string) => ofJob(job, 'needs')?.slice(1, -1).split(', ').sort();
	assert.deepEqual(needs('verified'), ['changes', 'check', 'report', ...rounds].sort());
	assert.deepEqual(needs('report'), ['changes', 'check', ...rounds].sort());
});

test('the gate’s step passes only when gate.ts does, which gets the comparison of pictures', () => {
	const steps = blockOf('verified').split(/\n      - /);
	// The last but one: the last keeps its verdict.
	const last = steps.at(-2)!.trimEnd();
	assert.ok(last.endsWith('\n          node src/cli/gate.ts --visual visual.json --verdict gate.json'), last);
	assert.match(steps.at(-1)!, /^name: Keep the gate's verdict\n\s+if: always\(\) && needs\.changes\.outputs\.web == 'true'\n\s+uses: actions\/upload-artifact@v4\n/);
	assert.ok(last.includes("\n        if: needs.changes.outputs.web == 'true'\n"));
	assert.ok(last.includes('\n          test "${{ needs.check.result }}" = success\n'));
	assert.doesNotMatch(last, /continue-on-error|\|\||set \+/);
	const given = steps.filter((step) => /download-artifact/.test(step) && /name: visual\n\s+path: web\/compatibility$/.test(step.trimEnd()));
	assert.equal(given.length, 1);
	assert.match(blockOf('report'), /name: visual\n\s+path: web\/compatibility\/reports\/visual\.json\n/);
});

test('each run started by hand has a check of its own name, and a name of its own; a release finds the full set’s by them', () => {
	const gate = "Web compatibility gate${{ inputs.selection == 'all' && ' (full set)' || '' }}";
	assert.equal(ofJob('verified', 'name'), gate);
	assert.ok(gate.includes(`'${FULL_GATE.replace('Web compatibility gate', '')}'`));
	assert.ok(workflow.includes(`\nrun-name: "\${{ inputs.release && '${RELEASE_RUN}' || '' }}"\n`));
	assert.ok(fullSet.includes(`\nrun-name: "\${{ inputs.release && '${FULL_RELEASE_RUN}' || '${FULL_RUN}' }}"\n`));
	assert.deepEqual(BY_HAND, [RELEASE_RUN]);
	// None of them is a pull request's; the small set is, and a run given no selection.
	assert.equal(pullRequestsOwn({ MYBICOCCA_SELECTION: 'all' }), false);
	assert.ok(pullRequestsOwn({ MYBICOCCA_SELECTION: 'small' }) && pullRequestsOwn({}));
});

test('a full set’s failures are accepted only by an administrator, on main, whoever runs it again', { skip: process.platform === 'win32' && !process.env.SHELL ? 'needs bash' : false }, () => {
	const step = blockOf('accepted').split(/\n      - /).find((s) => s.startsWith('name: By an administrator, on main\n'))!;
	assert.equal(blockOf('accepted').split(/\n      - /).indexOf(step), 1, 'before every other step');
	const text = step.split('        run: |\n')[1].replace(/^          /gm, '');
	// GitHub's answer to who has which role; one it does not know fails, as `gh` does.
	const gh = 'gh() { case "$2" in */collaborators/boss/permission) echo admin;; */collaborators/helper/permission) echo write;; *) return 1;; esac; }\n';
	const run = (GITHUB_REF: string, ACTOR: string, AGAIN: string) => spawnSync('bash', ['-e', '-c', gh + text], { env: { ...process.env, GITHUB_REPOSITORY: 'o/r', GITHUB_REF, ACTOR, AGAIN } }).status;
	assert.equal(run('refs/heads/main', 'boss', 'boss'), 0);
	for (const [ref, actor, again] of [
		['refs/heads/other', 'boss', 'boss'],
		['refs/heads/main', 'helper', 'helper'],
		['refs/heads/main', 'boss', 'helper'],
		['refs/heads/main', 'helper', 'boss'],
		['refs/heads/main', 'nobody', 'boss']
	])
		assert.equal(run(ref, actor, again), 1, `${actor}, run by ${again}, on ${ref}`);
});

const workflows = fileURLToPath(new URL('../../../../.github/workflows/', import.meta.url));
const fileOf = (name: string) => readFileSync(join(workflows, name), 'utf8').replaceAll('\r\n', '\n');
const fullSet = fileOf(FULL_WORKFLOW);
/** What starts a workflow, and all it takes, as written. */
const triggers = (text: string) => /\non:\n([\s\S]*?)\n(?=\S)/.exec(text)?.[1] ?? '';

test('the full set starts only by hand: its workflow has no other trigger, and nothing else asks for it', () => {
	assert.deepEqual([...triggers(fullSet).matchAll(/^  (\w+):/gm)].map((m) => m[1]), ['workflow_dispatch']);
	const jobs = fullSet.split('\njobs:\n')[1].split(/\n(?=  \w[\w-]*:\n)/).filter((job) => /^  \w/.test(job));
	assert.equal(jobs.length, 1);
	assert.match(jobs[0], new RegExp(`\n    name: ${CALLER}\n`));
	assert.match(jobs[0], /\n    uses: \.\/\.github\/workflows\/web-app\.yml\n    with:\n      selection: all\n      release-when-passed: \$\{\{ inputs\.release \}\}\n/);
	assert.doesNotMatch(fullSet, /continue-on-error|always\(\)|\n    if:/);
	// web-app.yml started by itself, or by a bot for a pull request, is given no selection: the small set.
	assert.deepEqual([...triggers(workflow).split('  workflow_dispatch:')[1].split('  workflow_call:')[0].matchAll(/^      ([\w-]+):/gm)].map((m) => m[1]), ['pr', 'release', 'accepted']);
	for (const name of readdirSync(workflows).filter((f) => f.endsWith('.yml') && f !== FULL_WORKFLOW)) {
		const text = fileOf(name);
		assert.doesNotMatch(text, /uses: \.\/\.github\/workflows\/web-(app|compatibility-full)\.yml/, name);
		assert.doesNotMatch(text, /workflow run web-compatibility-full|web-compatibility-full\.yml\/dispatches|-f selection/, name);
	}
});

test('web-app.yml’s first step passes a full set that a person started or ran again with its workflow, and refuses any other caller and every bot', { skip: process.platform === 'win32' && !process.env.SHELL ? 'needs bash' : false }, () => {
	const first = blockOf('changes').split('\n    steps:\n')[1].replace(/^ +#.*\n/gm, '').split(/\n(?=      - )/)[0];
	assert.match(first, /\n        if: inputs\.selection == 'all'\n/);
	assert.match(first, /\n          CALLER: \$\{\{ github\.workflow_ref \}\}\n          ACTOR: \$\{\{ github\.actor \}\}\n          AGAIN: \$\{\{ github\.triggering_actor \}\}\n/);
	const step = first.split('        run: |\n')[1].replace(/^          /gm, '');
	const own = `o/r/.github/workflows/${FULL_WORKFLOW}@refs/heads/main`;
	const run = (CALLER: string, GITHUB_EVENT_NAME: string, ACTOR: string, AGAIN: string) => spawnSync('bash', ['-e', '-c', step], { env: { ...process.env, GITHUB_REPOSITORY: 'o/r', CALLER, GITHUB_EVENT_NAME, ACTOR, AGAIN } }).status;
	assert.equal(run(own, 'workflow_dispatch', 'someone', 'someone'), 0);
	assert.equal(run(own, 'workflow_dispatch', 'someone', 'another-one'), 0);
	for (const [caller, event, actor, again] of [
		[own, 'workflow_dispatch', 'github-actions[bot]', 'github-actions[bot]'],
		[own, 'workflow_dispatch', 'someone', 'github-actions[bot]'],
		[own, 'workflow_dispatch', 'dependabot[bot]', 'someone'],
		[own, 'workflow_dispatch', '', 'someone'],
		[own, 'workflow_dispatch', 'someone', ''],
		[own, 'pull_request', 'someone', 'someone'],
		[own, 'push', 'someone', 'someone'],
		[own, 'schedule', 'someone', 'someone'],
		['o/r/.github/workflows/nightly.yml@refs/heads/main', 'workflow_dispatch', 'someone', 'someone'],
		[`other/r/.github/workflows/${FULL_WORKFLOW}@refs/heads/main`, 'workflow_dispatch', 'someone', 'someone'],
		['', 'workflow_dispatch', 'someone', 'someone']
	])
		assert.equal(run(caller, event, actor, again), 1, `${caller}: ${event} by ${actor}, run by ${again}`);
});

test('nothing of a full set runs without that first step: every job needs its job, and the gate fails without it', () => {
	const jobs = [...workflow.split('\njobs:\n')[1].matchAll(/^  (\w[\w-]*):$/gm)].map((m) => m[1]);
	const needs = (job: string): string[] => (ofJob(job, 'needs') ?? '').replace(/[[\]]/g, '').split(', ').filter(Boolean);
	const reaches = (job: string): boolean => job === 'changes' || needs(job).some(reaches);
	// These two are never a full set's: a release of one by hand, and a closed pull request's.
	assert.deepEqual(jobs.filter((job) => !reaches(job)), ['cleanup-preview', 'accepted']);
	assert.match(ofJob('accepted', 'if')!, /inputs\.release$/);
	assert.match(ofJob('cleanup-preview', 'if')!, /^github\.event_name == 'pull_request' && /);
	assert.ok(blockOf('verified').includes('\n        run: test "${{ needs.changes.result }}" = success\n'));
	// Run again alone, the gate and the release ask themselves whether it was a bot.
	for (const job of ['verified', 'release'])
		assert.match(blockOf(job).split('\n    steps:\n')[1].replace(/^ +#.*\n/gm, ''), /^      - name: .*\n        if: inputs\.selection == 'all' && contains\(github\.triggering_actor, '\['\)\n(?:        working-directory: \.\n)?        run: exit 1\n/, job);
});

test('the full set gives its jobs every permission they ask for: with less, GitHub starts none', () => {
	const asked = (text: string) => [...text.matchAll(/^\s+(actions|checks|contents|pull-requests|\w[\w-]*): (read|write)$/gm)].map((m) => [m[1], m[2]]);
	const given = new Map(asked(fullSet.split('\n  full:\n')[1]).map(([what, level]) => [what, level]));
	assert.ok(asked(workflow).length > 5);
	for (const file of [workflow, fileOf('web-compatibility-group.yml'), fileOf('web-compatibility-prototypes.yml')])
		for (const [what, level] of asked(file)) assert.ok(given.get(what) === 'write' || given.get(what) === level, `${what}: ${level}`);
});

test('no value in the workflows has a bare colon, with which GitHub refuses the whole file', () => {
	const folder = fileURLToPath(new URL('../../../../.github/workflows/', import.meta.url));
	for (const file of readdirSync(folder).filter((f) => f.endsWith('.yml'))) {
		let block = -1;
		for (const [i, line] of readFileSync(join(folder, file), 'utf8').split(/\r?\n/).entries()) {
			const indent = line.search(/\S/);
			if (indent < 0 || (block >= 0 && indent > block)) continue;
			block = -1;
			// Of a list's entry too: "- name: value".
			const [, lead, value] = /^(\s*(?:- )?)[\w-]+: +(.*)$/.exec(line) ?? [];
			if (value === undefined) continue;
			if (/^[|>][+-]?\d*\s*(?:#.*)?$/.test(value)) block = lead.length;
			else if (!/^["'{[#]/.test(value)) assert.doesNotMatch(value.replace(/\s#.*$/, ''), /:(?:\s|$)/, `${file}:${i + 1}`);
		}
	}
});

test('a pull request and a push to main start on the same paths, the composite actions among them', () => {
	const paths = [...(/\n    paths:\n((?:      - .*\n)+)/.exec(workflow)?.[1] ?? '').matchAll(/- '(.*)'/g)].map((m) => m[1]);
	const pattern = new RegExp(/ paths='(.*)'\n/.exec(workflow)?.[1] ?? '$^');
	assert.ok(paths.includes('.github/actions/**') && paths.length > 10);
	for (const path of paths) assert.match(path.replace('**', 'a/b.ts'), pattern);
	assert.doesNotMatch('web/README.md', pattern);
	assert.doesNotMatch('android/app/build.gradle.kts', pattern);
});

test('the full set waits in a queue of its own, which no push or pull request waits in', () => {
	assert.ok(fullSet.includes('\n  group: web-compatibility-full-${{ github.ref }}\n  cancel-in-progress: false\n'));
	assert.ok(
		workflow.includes(
			"\n  group: web-app-${{ inputs.release && format('release-{0}', github.ref) || inputs.selection == 'all' && format('full-{0}', github.run_id) || github.event.pull_request.number || inputs.pr || github.ref }}\n"
		)
	);
});

test('the selection comes from the environment, and an unknown one is refused', () => {
	assert.equal(selectionOf({}), 'all');
	assert.equal(selectionOf({ MYBICOCCA_SELECTION: '' }), 'all');
	assert.equal(selectionOf({ MYBICOCCA_SELECTION: 'small' }), 'small');
	for (const unknown of ['1', 'first']) assert.throws(() => selectionOf({ MYBICOCCA_SELECTION: unknown }), /not small, all/);
});

// The small set, which pull requests and pushes to main run (config/selection.ts), on a day all of JOINED holds.
const DAY = '2027-01-01';
const small = select(targets, 'small', DAY);
const set = smallSet(DAY);
const smallWholes = [...new Set(small.targets.map(whole))];
const sweep = (id: string) => /^widths-[a-z]+$/.test(id);

test('the small set is its base and its joined devices, each in its parts and with its choice, and leaves every other job to the full set', () => {
	assert.deepEqual(smallWholes.sort(), Object.keys(set).sort());
	assert.deepEqual(Object.keys(set).sort(), [...Object.keys(SMALL), ...JOINED.map((j) => j.id)].sort(), 'a device twice, or in both lists');
	for (const [id, chosen] of Object.entries(set)) {
		const own = small.targets.filter((t) => whole(t) === id);
		assert.equal(own.length, chosen.parts, id);
		if (chosen.parts > 1) assert.deepEqual(own.map((t) => t.part), Array.from({ length: chosen.parts }, (_, i) => ({ index: i + 1, of: chosen.parts })), id);
		for (const t of own) assert.deepEqual([t.only, t.small], [chosen.only, DAY], id);
		// The same target as in the full set: only its parts, its choice, its day and a sweep's shards differ.
		const full = targets.find((t) => (sweep(id) ? t.id === `${id}-0` : whole(t) === id))!;
		const strip = ({ id: _id, part: _part, only: _only, small: _small, ...rest }: Target & { part?: unknown }) =>
			rest.kind === 'sweep' ? { ...rest, shard: 0, count: 1 } : rest;
		for (const t of own) assert.deepEqual(strip(t), strip(full), id);
	}
	// A width sweep whole, one job per browser: every page of each of its shards.
	for (const id of Object.keys(set).filter(sweep)) {
		const own = small.targets.find((t) => t.id === id)!;
		assert.ok(own.kind === 'sweep' && own.shard === 0 && own.count === 1, id);
		assert.deepEqual(small.left.filter((t) => t.id.startsWith(`${id}-`)), [], `${id}: a shard left to the full set as well`);
	}
	const left = new Set(small.left.map(whole));
	for (const t of targets) {
		const shardOf = whole(t).replace(/-\d+$/, '');
		const inSet = whole(t) in set || (t.kind === 'sweep' && shardOf in set);
		assert.equal(left.has(whole(t)), !inSet, t.id);
	}
	assert.throws(() => select(targets.filter((t) => whole(t) !== 'chrome-91'), 'small', DAY), /names chrome-91, which is no target/);
	// Its words add up: the matrix's every target, a sweep's shards among those the set ran.
	const total = new Set(targets.map(whole)).size;
	assert.equal(small.total, total);
	const covered = total - new Set(small.left.map(whole)).size;
	assert.equal(
		leftOut(small.left, small.total),
		`This run is the small set: ${covered} of ${total} targets (each browser’s width sweep in one job). The other ${total - covered} run in the full set, started by hand before a release`
	);
	assert.ok(covered > smallWholes.length, 'a sweep is several targets of the matrix');
});

test('the base: Chrome, Firefox, Edge on Windows and Safari current, the oldest Chrome and Firefox, every width in both engines, the current Android phone and iPhone', () => {
	const base = small.targets.filter((t) => whole(t) in SMALL);
	const desktop = base.filter((t) => t.kind === 'desktop');
	assert.deepEqual([...new Set(desktop.map((t) => t.browser))].sort(), ['chrome', 'firefox', 'msedge', 'safari']);
	assert.ok(desktop.some((t) => provider.system(t.runner) === 'windows'), 'Windows, which many students use');
	assert.ok(desktop.every((t) => !t.only && !t.reportOnly && !('scale' in t && t.scale && t.scale !== 1)), 'the desktops run all, unscaled');
	for (const browser of ['chrome', 'firefox']) {
		const oldest = Math.min(...targets.flatMap((t) => (t.kind === 'old' && t.browser === browser ? [t.old] : [])));
		assert.ok(base.some((t) => t.kind === 'old' && t.browser === browser && t.old === oldest && !t.only), `the oldest ${browser}, all of it`);
	}
	assert.deepEqual(base.filter((t) => t.kind === 'sweep').map((t) => t.browser).sort(), ['chrome', 'firefox']);
	const newest = (kind: 'android' | 'ios') =>
		targets
			.filter((t) => t.kind === kind && t.family === 'phone' && t.browser === (kind === 'android' ? 'chrome' : 'safari'))
			.map((t) => (t.kind === 'android' ? t.api : t.kind === 'ios' ? t.version : ''))
			.sort((a, b) => Number.parseFloat(b) - Number.parseFloat(a))[0];
	assert.ok(base.some((t) => t.kind === 'android' && t.family === 'phone' && t.browser === 'chrome' && t.api === newest('android')), 'the current Android phone');
	assert.ok(base.some((t) => t.kind === 'ios' && t.family === 'phone' && t.browser === 'safari' && t.version === newest('ios')), 'the current iPhone');
	// The pictures of every page, of each engine that takes them.
	assert.deepEqual(base.flatMap((t) => (t.kind === 'desktop' && t.pictures ? [t.browser] : [])).sort(), targets.flatMap((t) => (t.kind === 'desktop' && t.pictures ? [t.browser] : [])).sort());
});

test('every phone and tablet of the small set runs a choice of scenarios, and every desktop and old release all of them', () => {
	// An iPad's choice has its turning, which a tablet's faults showed in.
	for (const j of JOINED.filter((j) => j.id.startsWith('ios-') && j.id.includes('-tablet-'))) assert.ok(new RegExp(j.only!).test('turning the calendar'), j.id);
	for (const t of small.targets) assert.equal(!!t.only, t.kind === 'android' || t.kind === 'ios', t.id);
	for (const t of small.targets) if (t.only) assert.doesNotThrow(() => new RegExp(t.only!), t.id);
	assert.ok(new RegExp(FAULT_SCENARIOS).test('layer coffeecapp-profile') && new RegExp(FAULT_SCENARIOS).test('Back while turned'));
	assert.ok(!new RegExp(FAULT_SCENARIOS).test('the browser starts'), 'starting the browser runs anyway, chosen or not');
});

test('the small set has light and dark and large text between its devices', () => {
	const screens = small.targets.flatMap((t) => (t.kind === 'android' ? t.screens : t.kind === 'ios' ? [t.screen] : []));
	assert.deepEqual([...new Set(screens.map((x) => x.dark))].sort(), [false, true]);
	assert.ok(screens.some((x) => x.text >= 1.5), 'large text');
	// Both languages: every target runs the English scenarios beside its Italian ones (suite/areas/english.ts).
});

test('the small set takes the slots of one round at most, the Macs’ 5 among them', () => {
	const plans = plan(small.targets, undefined);
	const macs = small.targets.filter((t) => provider.system(t.runner) === 'macos' || t.kind === 'ios').length;
	assert.ok(macs <= provider.slots.macos, `${macs} Macs`);
	assert.ok(small.targets.length <= provider.slots.total - provider.slots.reserved, `${small.targets.length} jobs`);
	for (const p of plans) assert.equal(p.maxParallel, p.targets.length, p.group);
	// The matrix has no group of nothing: GitHub refuses an empty matrix.
	assert.ok(plans.every((p) => p.targets.length > 0));
});

test('a device joins the small set for at most two weeks from the run that showed its fault, and leaves it by itself after', () => {
	for (const j of JOINED) {
		assert.match(j.added, /^\d{4}-\d{2}-\d{2}$/, j.id);
		assert.match(j.until, /^\d{4}-\d{2}-\d{2}$/, j.id);
		const days = (Date.parse(j.until) - Date.parse(j.added)) / 86_400_000;
		assert.ok(days >= 0 && days <= 14, `${j.id}: ${days} days from ${j.added} to ${j.until}`);
		assert.ok(j.fault.length > 10, `${j.id}: which fault, in which run`);
		assert.ok(!(j.id in SMALL), `${j.id} is in the base already`);
	}
	// On a fixed day: an entry holds through its last day, and is gone the day after, said by outOfDate.
	const first = JOINED.reduce((a, b) => (a.until <= b.until ? a : b));
	const next = new Date(Date.parse(first.until) + 86_400_000).toISOString().slice(0, 10);
	assert.ok(first.id in smallSet(first.until));
	assert.ok(!(first.id in smallSet(next)));
	assert.ok(outOfDate(next).includes(first) && !outOfDate(first.until).includes(first));
	// Far past every date the base alone is left, and the set still a valid matrix.
	assert.deepEqual(Object.keys(smallSet('2099-01-01')).sort(), Object.keys(SMALL).sort());
	assert.deepEqual(outOfDate('2099-01-01'), JOINED);
	assert.ok(plan(select(targets, 'small', '2099-01-01').targets, undefined).length > 0);
});
