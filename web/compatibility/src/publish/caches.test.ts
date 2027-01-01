// GitHub keeps 10 GB of caches for the whole repository. Those a pull request saves only it can read, and they push
// out the ones of the base branch that every pull request reads: so .github/workflows/caches.yml alone saves.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const github = new URL('../../../../.github/', import.meta.url);
const files = [
	...readdirSync(new URL('workflows/', github)).map((file) => `workflows/${file}`),
	...readdirSync(new URL('actions/', github)).map((action) => `actions/${action}/action.yml`).filter((file) => existsSync(new URL(file, github)))
].map((file) => ({ file, text: readFileSync(new URL(file, github), 'utf8').replaceAll('\r\n', '\n') }));

/** Who else may save, and why it is no pull request's copy. */
const SAVES: Record<string, string> = {
	'workflows/caches.yml': 'saves only for the branches pull requests are opened against',
	'workflows/live-tests.yml': "the journal its next night goes on from; runs at night and by hand, never for a pull request"
};

/** The steps of a file that use an action, each as its text: from its dash to the next step. */
const steps = (text: string, action: RegExp) => text.split(/\n(?= +- (?:name|uses|id|if|run|env|shell|working-directory):)/).filter((step) => action.test(step));
/** A cache step's entry: its paths and key, whatever job names the values it is made of. */
const entry = (step: string) => {
	const path = /\n( +)path: (?:\|\n((?:\1  .*\n?)+)|(.*))/.exec(step);
	const paths = (path?.[2] ?? path?.[3] ?? '').split('\n').map((p) => p.trim()).filter(Boolean);
	return { paths, key: /\n +key: (.*)/.exec(step)?.[1].replace(/(?:needs|steps)\.[\w-]+\.outputs/g, 'outputs') ?? '' };
};

test('no workflow but caches.yml saves a cache: the others read, and setup actions keep none of their own', () => {
	for (const { file, text } of files) {
		if (!SAVES[file]) assert.doesNotMatch(text, /uses: actions\/cache(?:\/save)?@/, `${file} saves a cache: let caches.yml save it, and read it with actions/cache/restore`);
		assert.doesNotMatch(text, /^ +(?:cache: ['"]?(?:npm|pnpm|yarn|gradle|maven|pip)|cache-dependency-path:)/m, `${file}: a setup action's cache is saved by every pull request`);
		// Gradle's action saves by itself on the default branch: an entry for each job and commit.
		if (file !== 'workflows/caches.yml') for (const step of steps(text, /uses: gradle\/actions\/setup-gradle@/)) assert.match(step, /\n +cache-read-only: true(?:\n|$)/, `${file}: Gradle's action saves on main`);
	}
	const { text } = files.find((f) => f.file === 'workflows/caches.yml')!;
	assert.match(text, /\non:\n  push:\n(?:    #.*\n)*    branches: \[main, feat\/onboarding-redesign\]\n(?:    .*\n)*(?:  #.*\n)*  workflow_dispatch:\n\n/, 'nothing else starts it');
	for (const job of text.split('\njobs:\n')[1].split(/\n(?=  [\w-]+:\n)/)) assert.match(job, /^ {2}look:\n(?:.*\n)*? {4}if: contains\(fromJSON\('\["main","feat\/onboarding-redesign"\]'\), github\.ref_name\)\n|\n {4}needs: look\n/, 'a run by hand on another branch saves nothing');
	const starts = [...text.split('\njobs:\n')[0].matchAll(/^ {6}- '(.*)'$/gm)].map(([, path]) => path);
	assert.ok(starts.length);
	for (const path of starts) assert.ok(existsSync(new URL(`../${path.replace('/**', '/')}`, github)), `${path} is no longer there, and starts nothing`);
	const { text: nightly } = files.find((f) => f.file === 'workflows/live-tests.yml')!;
	assert.doesNotMatch(nightly.split('\njobs:\n')[0], /pull_request|workflow_call|\n  push:/);
});

test('what is read under a key is saved by caches.yml, with the same paths: GitHub finds it by both', () => {
	const caches = files.find((f) => f.file === 'workflows/caches.yml')!.text;
	const looked = steps(caches, /uses: actions\/cache\/restore@/).map((step) => ({ id: /(?:- |\n +)id: (.*)/.exec(step)?.[1], ...entry(step) }));
	const saved = steps(caches, /uses: actions\/cache\/save@/).map((step) => {
		const { paths, key } = entry(step);
		// A step may save under the key an earlier one looked up.
		const from = /steps\.([\w-]+)\.outputs\.cache-primary-key/.exec(step)?.[1];
		return { paths, key: from ? looked.find((l) => l.id === from)?.key : key };
	});
	const read = files.filter((f) => !SAVES[f.file]).flatMap(({ file, text }) => steps(text, /uses: actions\/cache\/restore@/).map((step) => ({ file, ...entry(step) })));
	assert.ok(read.length >= 4, `only ${read.length} steps read a cache`);
	for (const { file, paths, key } of read) {
		assert.ok(paths.length && key, `${file}: a step without path or key`);
		assert.ok(saved.some((s) => s.key === key && s.paths.join('\n') === paths.join('\n')), `${file} reads ${key} from ${paths.join(', ')}, which caches.yml never saves`);
	}
});
