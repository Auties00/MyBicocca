// What web-app.yml itself must hold to: who may release, that the gate sees every target, and which runs stop
// which. Read as text, for the parts that no run of a pull request shows before they matter.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { SAME_FILES, WEB_FILES } from '../config/webFiles.ts';
import { SETUP_STOPPED } from '../setup/steadily.ts';
import { BUILD_JOB, GATE_JOB, REPORT_JOB } from './released.ts';

const workflows = new URL('../../../../.github/workflows/', import.meta.url);
const fileOf = (name: string) => readFileSync(new URL(name, workflows), 'utf8').replaceAll('\r\n', '\n');
const workflow = fileOf('web-app.yml');
const blockOf = (job: string) => workflow.split(`\n  ${job}:\n`)[1]?.split(/\n  \w[\w-]*:\n/)[0] ?? '';
/** One key of a job, as written. */
const ofJob = (job: string, key: string) => new RegExp(`^    ${key}: (.*)$`, 'm').exec(blockOf(job))?.[1];
const needs = (job: string) => ofJob(job, 'needs')?.replace(/[[\]]/g, '').split(', ') ?? [];
const jobs = [...workflow.split('\njobs:\n')[1]!.matchAll(/^  (\w[\w-]*):$/gm)].map((m) => m[1]!);
/** The jobs that call the targets' workflow. */
const calls = jobs.filter((job) => ofJob(job, 'uses') === './.github/workflows/web-compatibility-group.yml');
const bash = { skip: process.platform === 'win32' && !process.env.SHELL ? 'needs bash' : false };

test('main is released after its own push’s gate, or by hand naming a run and its failures; nothing else deploys it', () => {
	assert.equal(ofJob('release', 'needs'), '[verified, accepted]');
	// The status function is needed: without one GitHub skips the job when any before the gate was skipped.
	assert.equal(
		ofJob('release', 'if'),
		"${{ !cancelled() && github.ref == 'refs/heads/main' && ((github.event_name == 'push' && needs.verified.result == 'success') || (github.event_name == 'workflow_dispatch' && inputs.release && needs.accepted.result == 'success')) }}"
	);
	assert.equal(ofJob('accepted', 'if'), "github.event_name == 'workflow_dispatch' && inputs.release");
	const accepted = blockOf('accepted');
	for (const line of ['run-id: ${{ inputs.release }}', 'name: gate', 'ACCEPTED: ${{ inputs.accepted }}', 'run: node src/cli/released.ts --run "$RUN" --verdict accepted/gate.json']) assert.ok(accepted.includes(` ${line}\n`), line);
	assert.ok(ofJob('changes', 'if')!.endsWith(' && !inputs.release') && ofJob('verified', 'if')!.endsWith(' && !inputs.release'), 'nothing is built or tested');
	assert.ok(blockOf('release').includes('\n          run-id: ${{ inputs.release || github.run_id }}\n'), 'the build that was tested');
	const production = jobs.filter((job) => /wrangler deploy|name: production/.test(blockOf(job)));
	assert.deepEqual(production, ['release']);
	for (const [job, name] of [['check', BUILD_JOB], ['report', REPORT_JOB], ['verified', GATE_JOB]] as const) assert.equal(ofJob(job, 'name'), name);
});

test('failures are accepted only by an administrator, on main, whoever runs it again', bash, () => {
	const steps = blockOf('accepted').split(/\n      - /);
	const step = steps.find((s) => s.startsWith('name: By an administrator, on main\n'))!;
	assert.equal(steps.indexOf(step), 1, 'before every other step');
	const text = step.split('        run: |\n')[1]!.replace(/^          /gm, '');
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
	] as const)
		assert.equal(run(ref, actor, again), 1, `${actor}, run by ${again}, on ${ref}`);
});

test('a release and a rollback wait for each other, and a rollback for nothing else', () => {
	assert.ok(blockOf('release').includes('\n    concurrency:\n      group: web-production\n      cancel-in-progress: false\n'));
	assert.ok(fileOf('web-app-rollback.yml').includes('\nconcurrency:\n  group: web-production\n  cancel-in-progress: false\n'));
});

test('a new push stops the run of its pull request; no run of main’s is stopped', () => {
	const [, group, stops] = /\nconcurrency:\n  group: (.*)\n  cancel-in-progress: (.*)\n/.exec(workflow)!;
	assert.equal(group, "web-app-${{ inputs.release && format('release-{0}', github.ref) || github.event.pull_request.number || inputs.pr || github.ref }}");
	assert.equal(stops, "${{ (github.event_name == 'pull_request' || github.event.inputs.pr) && true || false }}");
});

test("a run's devices wait for those of the run before, main's in the same line and none thrown out of it; the first devices and the later waves wait for none", () => {
	const line = '\n    concurrency:\n      group: web-devices-${{ matrix.group }}\n      queue: max\n';
	assert.deepEqual(calls.filter((job) => blockOf(job).includes(line)), ['compatibility', 'compatibility-macos']);
	assert.deepEqual(calls.filter((job) => blockOf(job).includes('concurrency:')), ['compatibility', 'compatibility-macos']);
});

test('the gate runs however the others ended, and it and the report wait for every call of the targets', () => {
	assert.equal(ofJob('verified', 'if'), "always() && github.event.action != 'closed' && !inputs.release");
	assert.equal(ofJob('verified', 'continue-on-error'), undefined, 'a red gate would count as passed');
	assert.ok(calls.length > 4, calls.join(', '));
	for (const job of ['verified', 'report']) assert.deepEqual(needs(job).sort(), ['changes', 'check', ...calls].sort(), job);
	// Every wave asks for what the calls before it left, and all of it is judged by the same earlier runs.
	for (const [wave, which] of [['wave-2', 'others'], ['macos-wave-2', 'macos'], ['macos-wave-3', 'macos'], ['macos-wave-4', 'macos']] as const) assert.ok(blockOf(wave).includes(`node src/cli/waves.ts ${which}\n`), wave);
	const judged = jobs.filter((job) => blockOf(job).includes('MYBICOCCA_EARLIER: ${{ needs.check.outputs.earlier }}\n'));
	assert.deepEqual(judged.sort(), ['macos-wave-2', 'macos-wave-3', 'macos-wave-4', 'report', 'report-start', 'verified', 'wave-2']);
});

/** The jobs of devices and for them that start for a pull request with these files changed: the first job's own script, then each job's `if`. */
function started(changed: string[], nav = false) {
	const script = blockOf('changes').split('\n      - id: diff\n')[1]!.split('        run: |\n')[1]!.split(/\n      - /)[0]!.replace(/^          /gm, '');
	const { stdout, stderr, status } = spawnSync('bash', ['-e', '-c', `GITHUB_OUTPUT=$(mktemp)\ntrap 'cat "$GITHUB_OUTPUT"; rm "$GITHUB_OUTPUT"' EXIT\ngit() { printf '%s\\n' "$FILES"; }\n${script}`], {
		env: { ...process.env, FILES: changed.join('\n'), EVENT: 'pull_request', BASE: 'base', NAV: String(nav) },
		encoding: 'utf8'
	});
	assert.equal(status, 0, stderr);
	const known: Record<string, string> = Object.fromEntries(stdout.trim().split('\n').map((line) => [`changes.outputs.${line.split('=')[0]}`, line.split('=')[1]!]));
	/** An `if` as GitHub reads it: what no job said is empty. */
	const holds = (condition = '') =>
		Function('value', 'cancelled', `return !!(${condition.replace(/^\$\{\{|\}\}$/g, '').replace(/needs\.([\w-]+\.(?:result|outputs\.[\w-]+))/g, "value('$1')") || true})`)((key: string) => known[key] ?? '', () => false) as boolean;
	if (holds(ofJob('check', 'if'))) {
		known['check.result'] = 'success';
		const matrix = /\n        id: coverage\n(?:        if: (.*)\n)?/.exec(blockOf('check'))!;
		if (holds(matrix[1])) for (const output of ['first', 'first-macos', 'groups', 'groups-macos']) known[`check.outputs.${output}`] = '{}';
	}
	return jobs.filter((job) => {
		if (!calls.includes(job) && !/wave|^firefox-ios|^prototypes$/.test(job)) return false;
		if (!holds(ofJob(job, 'if'))) return false;
		// Every wave finds a target that was left over.
		if (job.includes('wave')) known[`${job}.outputs.groups`] = known[`${job}.outputs.groups-macos`] = '{}';
		return true;
	});
}

test('devices start for a change of the student app or of the suite, all of them, and for nothing else', bash, () => {
	const all = jobs.filter((job) => calls.includes(job) || /wave|^firefox-ios|^prototypes$/.test(job));
	assert.ok(all.length > calls.length + 4, all.join(', '));
	const app = 'web/apps/consumer/src/routes/+layout.svelte';
	for (const files of [[app], ['web/packages/ui/src/index.ts'], ['web/compatibility/src/cli/run.ts'], ['web/package-lock.json'], ['web/apps/admin/src/app.html', app]]) assert.deepEqual(started(files), all, files.join(', '));
	for (const [what, files] of Object.entries({
		'the admin app': ['web/apps/admin/src/app.html', 'web/apps/admin/package.json'],
		'the landing page': ['web/landing-page/src/pages/index.astro'],
		'the Android app': ['android/apps/consumer/src/main/AndroidManifest.xml'],
		documents: ['README.md', 'web/README.md', 'docs/architecture.md']
	}))
		assert.deepEqual(started(files), [], `only ${what}`);
	assert.deepEqual(started([app], true), [], 'labelled nav');
});

test('Firefox for iOS needs a Mac only where the cache lacks it, and its build is tried again before the devices without it run', () => {
	assert.equal(ofJob('firefox-ios', 'runs-on'), 'ubuntu-latest');
	assert.ok(ofJob('firefox-ios-build', 'if')!.includes("needs.firefox-ios.outputs.artifact == ''"));
	assert.ok(ofJob('firefox-ios-again', 'if')!.includes("needs.firefox-ios.outputs.artifact == '' && needs.firefox-ios-build.result != 'success'"));
	for (const [job, build] of [['compatibility-macos', 'firefox-ios-build'], ['firefox-ios-again', 'macos-wave-2'], ['compatibility-macos-2', 'firefox-ios-again']] as const) assert.ok(needs(job).includes(build), job);
});

test('a job without Firefox for iOS ends as its machine’s setup stopped, for the next wave', bash, () => {
	const step = fileOf('web-compatibility-group.yml').split(/\n      - /).find((s) => s.startsWith('name: Unpack Firefox for iOS\n'))!;
	const { stdout, status } = spawnSync('bash', ['-e', '-c', `RUNNER_TEMP=$(mktemp -d); GITHUB_ENV=$RUNNER_TEMP/env\ntrap 'cat "$GITHUB_ENV"' EXIT\n${step.split('        run: |\n')[1]!.split(/\n\n/)[0]!}`], { encoding: 'utf8' });
	assert.equal(status, 1);
	assert.ok(stdout.startsWith(`MYBICOCCA_SETUP_STOPPED=${SETUP_STOPPED}: `), stdout);
});

test('the gate’s step passes only when gate.ts does', () => {
	const steps = blockOf('verified').split(/\n      - /);
	const step = steps.find((s) => s.includes('id: gate\n'))!.trimEnd();
	assert.ok(step.endsWith('\n          node src/cli/gate.ts --verdict gate.json'), step);
	assert.ok(step.includes("\n        if: needs.changes.outputs.web == 'true'\n") && step.includes('\n          test "${{ needs.check.result }}" = success\n'));
	assert.doesNotMatch(step, /continue-on-error|\|\||set \+/);
	assert.match(steps.at(-1)!, /^name: Keep the gate's verdict\n\s+if: always\(\)/);
});

test('known reds count in a pull request’s run only, in every job of it', () => {
	const own = "MYBICOCCA_KNOWN: ${{ (github.event_name == 'pull_request' || github.event.inputs.pr) && '1' || '0' }}";
	assert.ok(workflow.split('\njobs:\n')[0]!.includes(`\nenv:\n`) && workflow.split('\njobs:\n')[0]!.includes(`\n  ${own}\n`));
	assert.ok(fileOf('web-compatibility-group.yml').includes(` ${own}\n`), 'a called workflow gets no environment of its caller’s');
});

test('a pull request and a push to main start on the web app’s files, the same that make two runs the same', () => {
	const paths = [...(/\n    paths:\n((?:      - .*\n)+)/.exec(workflow)?.[1] ?? '').matchAll(/- '(.*)'/g)].map((m) => m[1]!);
	assert.deepEqual(paths.map((path) => path.replace(/\/\*\*$/, '')).sort(), [...WEB_FILES].sort());
	// Two runs are the same only with what the app shows from elsewhere the same too (settings/about.ts, scripts/licences.ts).
	assert.deepEqual(SAME_FILES, [...WEB_FILES, 'android/apps/consumer/version.properties', 'LICENSE']);
	const pattern = new RegExp(/ paths='(.*)'\n/.exec(workflow)?.[1] ?? '$^');
	for (const path of paths) assert.match(path.replace('**', 'a/b.ts'), pattern);
	assert.doesNotMatch('web/README.md', pattern);
	assert.doesNotMatch('android/app/build.gradle.kts', pattern);
});

test('no value in the workflows has a bare colon, with which GitHub refuses the whole file', () => {
	for (const file of readdirSync(workflows).filter((f) => f.endsWith('.yml'))) {
		let block = -1;
		for (const [i, line] of fileOf(file).split('\n').entries()) {
			const indent = line.search(/\S/);
			if (indent < 0 || (block >= 0 && indent > block)) continue;
			block = -1;
			// Of a list's entry too: "- name: value".
			const [, lead, value] = /^(\s*(?:- )?)[\w-]+: +(.*)$/.exec(line) ?? [];
			if (lead === undefined || value === undefined) continue;
			if (/^[|>][+-]?\d*\s*(?:#.*)?$/.test(value)) block = lead.length;
			else if (!/^["'{[#]/.test(value)) assert.doesNotMatch(value.replace(/\s#.*$/, ''), /:(?:\s|$)/, `${file}:${i + 1}`);
		}
	}
});
