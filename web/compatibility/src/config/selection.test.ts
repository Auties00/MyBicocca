import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { GROUPS, groupOf } from './groups.ts';
import { targets } from './matrix.ts';
import { whole } from './parts.ts';
import { minutesOf, plan } from './plan.ts';
import type { Target } from './schema.ts';
import { FIRST, SECOND_RUN, select, selectionOf } from './selection.ts';

const first = select(targets, 'first').targets;
const second = select(targets, 'second').targets;
/** What of a target must be in the first wave as often as it is in the matrix: at least once. */
const covers = (what: string, of: (t: Target) => (string | undefined)[]) => {
	const has = new Set(first.flatMap(of));
	const missing = [...new Set(targets.flatMap(of))].filter((v) => v !== undefined && !has.has(v));
	assert.deepEqual(missing, [], `${what} not in the first wave`);
};

test('the two waves together are the whole matrix, no target twice and none missing', () => {
	assert.deepEqual([...first, ...second].map((t) => t.id).sort(), targets.map((t) => t.id).sort());
	assert.deepEqual(select(targets, 'all'), { targets: [...targets], left: [] });
	assert.deepEqual(select(targets, 'first').left, second);
	const names = new Set(targets.map(whole));
	assert.deepEqual([...FIRST].filter((id) => !names.has(id)), [], 'a name in the list that is no target');
	for (const wave of [first, second]) for (const g of GROUPS) assert.ok(wave.some((t) => groupOf(t) === g), `a wave has nothing of ${g}: its matrix would be empty`);
});

test('a target run in parts is in one wave with all its parts', () => {
	for (const t of targets) {
		const parts = targets.filter((o) => whole(o) === whole(t));
		assert.ok([0, parts.length].includes(first.filter((o) => whole(o) === whole(t)).length), whole(t));
	}
});

test('the first wave has every browser, system, version of iOS and Android, and kind of device', () => {
	covers('browsers', (t) => [t.browser]);
	covers('runners', (t) => [t.runner]);
	covers('versions', (t) => [t.kind === 'ios' ? `iOS ${t.version}` : t.kind === 'android' ? `Android ${t.api}` : undefined]);
	covers('families', (t) => [t.kind === 'ios' || t.kind === 'android' ? `${t.kind} ${t.family} ${groupOf(t)}` : undefined]);
	covers('display scalings', (t) => [t.kind === 'desktop' ? `${t.browser === 'msedge' ? 'chrome' : t.browser} ${t.scale}` : undefined]);
	covers('targets that take pictures', (t) => [t.kind === 'desktop' && t.pictures ? t.id : undefined]);
	for (const browser of ['chrome', 'firefox', 'msedge']) {
		const versions = (list: readonly Target[]) => list.flatMap((t) => (t.kind === 'old' && t.browser === browser ? [t.old] : [])).sort((a, b) => a - b);
		assert.equal(versions(first)[0], versions(targets)[0], `the oldest ${browser}`);
		assert.ok(versions(first).length > 1, `a ${browser} between the oldest and the current one`);
	}
});

test('of each Android emulator the first wave runs one configuration, and together they have every setting', () => {
	const emulator = (t: Target) => whole(t).replace(/-\d$/, '');
	const android = targets.filter((t) => t.kind === 'android');
	for (const id of new Set(android.map(emulator))) assert.equal(new Set(first.filter((t) => emulator(t) === id).map(whole)).size, 1, id);
	const settings = (t: Target) => (t.kind === 'android' ? Object.entries(t.screens[0]).map(([k, v]) => `${k} ${v}`) : []);
	covers('settings', settings);
	covers('settings of phones, tablets and foldables', (t) => (t.kind === 'android' ? settings(t).map((s) => `${t.family}: ${s}`) : []));
	// The settings that move the page about, with each of the two engines.
	covers('bars, navigation, theme and turning by browser', (t) =>
		t.kind === 'android' && ['chrome', 'firefox'].includes(t.browser) ? settings(t).filter((s) => /^(bars|navigation|dark|turned|text)/.test(s)).map((s) => `${t.browser}: ${s}`) : []
	);
	assert.ok(new Set(first.flatMap((t) => (t.kind === 'android' ? [whole(t).at(-1)] : []))).size === 3);
});

test('the iOS targets of the first wave have every text size, both themes, every bar and a turned iPad', () => {
	covers('iOS settings', (t) => (t.kind === 'ios' ? Object.entries(t.screen).map(([k, v]) => `${k} ${typeof v === 'number' ? v.toFixed(2) : v}`) : []));
});

test('the first wave takes less than a day by the plan’s own minutes', () => {
	const hours = Math.max(...plan(first).map((p) => p.targets.reduce((sum, t) => sum + minutesOf(t), 0) / 60 / p.maxParallel));
	assert.ok(hours <= 24, `${hours.toFixed(1)} hours`);
});

// What the workflow file itself must hold to for the second wave, which is started by hand.
const workflow = readFileSync(fileURLToPath(new URL('../../../../.github/workflows/web-app.yml', import.meta.url)), 'utf8').replaceAll('\r\n', '\n');
/** One key of a job, as written. */
const ofJob = (job: string, key: string) => {
	const block = workflow.split(`\n  ${job}:\n`)[1]?.split(/\n  \w[\w-]*:\n/)[0] ?? '';
	return new RegExp(`^    ${key}: (.*)$`, 'm').exec(block)?.[1];
};

test('only a push to main releases, after its own gate: no run started by hand does', () => {
	assert.equal(ofJob('release', 'needs'), 'verified');
	assert.equal(ofJob('release', 'if'), "github.event_name == 'push' && github.ref == 'refs/heads/main'");
	// A push has no inputs, and so runs the first wave.
	assert.ok(workflow.includes("\n  MYBICOCCA_SELECTION: ${{ inputs.selection || 'first' }}\n"));
	const production = workflow.split(/\n(?=  \w[\w-]*:\n)/).filter((job) => /wrangler deploy|name: production/.test(job));
	assert.deepEqual(production.map((job) => job.trim().split(':')[0]), ['release']);
});

test('the second wave has a check of its own name, and its runs one the ticks are told by', () => {
	assert.equal(ofJob('verified', 'name'), "Web compatibility gate${{ inputs.selection == 'second' && ' (second wave)' || '' }}");
	assert.ok(workflow.includes(`\nrun-name: "\${{ inputs.selection == 'second' && '${SECOND_RUN}' || '' }}"\n`));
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

test('the second wave has a queue of its own, which no push or pull request waits in', () => {
	assert.ok(workflow.includes("\n  group: web-app-${{ inputs.selection == 'second' && format('second-{0}', github.ref) || github.event.pull_request.number || inputs.pr || github.ref }}\n"));
});

test('the selection comes from the environment, and an unknown one is refused', () => {
	assert.equal(selectionOf({}), 'all');
	assert.equal(selectionOf({ MYBICOCCA_SELECTION: '' }), 'all');
	assert.equal(selectionOf({ MYBICOCCA_SELECTION: 'first' }), 'first');
	assert.throws(() => selectionOf({ MYBICOCCA_SELECTION: '1' }), /first, second, all/);
});
