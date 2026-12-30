// The pictures of the apps' screens come first: what a workflow's run is for and whether it waits for them
// (.github/actions/pull-request), and the one job that commits them and starts the rest (.github/actions/commit-pictures),
// against a repository of git and a GitHub of the test's own. Of the workflows, what no run shows before it matters.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { type IncomingMessage, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';
// @ts-expect-error: plain JavaScript of the action, without types.
import * as commitPictures from '../../../../.github/actions/commit-pictures/commit.mjs';
// @ts-expect-error: plain JavaScript of the action, without types.
import * as pullRequest from '../../../../.github/actions/pull-request/run.mjs';
import { MERGED_JOB } from './earlier.ts';
import { GATE_JOB } from './released.ts';

interface Result {
	state: string;
	sha: string;
	commit?: string;
	changed: number;
	reason?: string;
}
interface Run {
	pr: string;
	own: boolean;
	wait: string;
	commit: string;
	web: string;
	unplanned: string;
}
const { finish, gitHubOf, gitIn, picturesIn, MOST, STATUS } = commitPictures as {
	finish(job: Record<string, unknown>, tools: Record<string, unknown>): Promise<Result>;
	gitHubOf(of: Record<string, unknown>): Record<string, unknown>;
	gitIn(cwd: string): Record<string, unknown>;
	picturesIn(folder: string): { path: string }[];
	MOST: { picture: number; commit: number };
	STATUS: Record<string, string>;
};
const { runOf, asked, BOT, WAITS, STARTED, MOVED_ON } = pullRequest as {
	runOf(run: Record<string, unknown>, ask: Record<string, unknown>): Promise<Run>;
	asked(of: Record<string, unknown>): Record<string, unknown>;
	BOT: string;
	WAITS: string;
	STARTED: string;
	MOVED_ON: string;
};

const root = mkdtempSync(join(tmpdir(), 'screenshots-'));
after(() => rmSync(root, { recursive: true, force: true }));
let folders = 0;
const folder = () => {
	const path = join(root, String(folders++));
	mkdirSync(path);
	return path;
};
const git = (cwd: string, ...args: string[]) => {
	const { status, stdout, stderr } = spawnSync('git', ['-c', 'user.name=Someone', '-c', 'user.email=someone@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
	assert.equal(status, 0, `git ${args.join(' ')}: ${stderr}`);
	return stdout.trim();
};
const put = (cwd: string, path: string, content: string | Buffer) => {
	mkdirSync(dirname(join(cwd, path)), { recursive: true });
	writeFileSync(join(cwd, path), content);
};

/** A PNG whose one row is `says`. */
function png(says: string) {
	const chunk = (type: string, data: Buffer) => {
		const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
		const out = Buffer.alloc(body.length + 8);
		out.writeUInt32BE(data.length, 0);
		body.copy(out, 4);
		out.writeUInt32BE(crc32(body), body.length + 4);
		return out;
	};
	return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', Buffer.alloc(13, 1)), chunk('IDAT', Buffer.from(says)), chunk('IEND', Buffer.alloc(0))]);
}
const webp = (says: string) => {
	const body = Buffer.from(`WEBPVP8 ${says.padEnd(16)}`, 'latin1');
	const head = Buffer.from('RIFF0000', 'latin1');
	head.writeUInt32LE(body.length, 4);
	return Buffer.concat([head, body]);
};
const MAP = 'web/apps/consumer/tools/screenshots/it/mobile/dark/Screenshot_Map.png';
const HOME = 'android/tools/screenshots/en/light/Screenshot_Home.png';
const LANDING = 'web/landing-page/src/assets/screens/web/mobile/it/dark/map.webp';

interface Ran {
	event: string;
	status: string;
	conclusion?: string;
	actor?: { login: string };
	jobs?: { name: string; conclusion: string }[];
}
const job = (name: string, conclusion = 'success') => ({ name, conclusion });
/** A run that ended waiting for the pictures, one that tested, and one started for them earlier. */
const waited: Ran = { event: 'pull_request', status: 'completed', conclusion: 'success', jobs: [job('Android app touched'), job('Unit tests', 'skipped'), job(WAITS)] };
const tested: Ran = { event: 'pull_request', status: 'completed', conclusion: 'success', jobs: [job('Android app touched'), job('Unit tests'), job(WAITS, 'skipped')] };
const began = (status: string, conclusion?: string): Ran => ({ event: 'workflow_dispatch', status, conclusion, actor: { login: BOT } });

/** GitHub: a pull request, its branch as the bare repository `remote` has it, and the workflows started. */
async function gitHub(remote: string, pull: Record<string, unknown> = {}, { ran = { 'web-app.yml': [waited], 'android-ci.yml': [waited] }, refused = '', fails = 0 }: { ran?: Record<string, Ran[]>; refused?: string; fails?: number } = {}) {
	const runs = Object.entries(ran).flatMap(([workflow, of]) => of.map((run, i) => ({ id: Object.keys(ran).indexOf(workflow) * 10 + i, workflow, ...run })));
	const started: { workflow: string; ref: string; inputs: Record<string, string> }[] = [];
	const said: string[] = [];
	const body = async <T>(request: IncomingMessage) => {
		let text = '';
		for await (const part of request) text += part;
		return JSON.parse(text) as T;
	};
	const server = createServer((request, response) => {
		void (async () => {
			const path = request.url!.replace('/repos/o/r/', '');
			const say = (what: unknown, status = 200) => response.writeHead(status, { 'content-type': 'application/json' }).end(what === undefined ? '' : JSON.stringify(what));
			const starts = /^actions\/workflows\/([\w.-]+)\/dispatches$/.exec(path);
			if (path === 'pulls/7' && fails-- > 0) return say({}, 502);
			if (path === 'pulls/7') return say({ number: 7, state: 'open', mergeable: true, base: { ref: 'main', sha: 'b' }, ...pull });
			if (path === 'git/ref/heads/topic') return say({ object: { sha: git(remote, 'rev-parse', 'topic') } });
			const listed = /^actions\/workflows\/([\w.-]+)\/runs\?/.exec(path);
			if (listed) return say({ workflow_runs: [...runs.filter((r) => r.workflow === listed[1]), { id: 99, event: 'push', status: 'completed' }] });
			const jobsOfRun = /^actions\/runs\/(\d+)\/jobs/.exec(path);
			if (jobsOfRun) return say({ jobs: runs.find((r) => r.id === Number(jobsOfRun[1]))!.jobs });
			if (starts && request.method === 'POST') {
				if (starts[1] === refused) return say({}, 500);
				started.push({ workflow: starts[1]!, ...(await body<{ ref: string; inputs: Record<string, string> }>(request)) });
				return say(undefined, 204);
			}
			if (path.startsWith('statuses/')) {
				const { context, state } = await body<{ context: string; state: string }>(request);
				said.push(`${path.replace('statuses/', '')} ${context}: ${state}`);
				return say({}, 201);
			}
			return say({}, 404);
		})();
	});
	await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
	return {
		started,
		said,
		github: gitHubOf({ repository: 'o/r', token: 't', api: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, wait: 1 }),
		[Symbol.dispose]: () => void server.close()
	};
}

/** A branch `topic` with the pictures `before`, and a checkout of it as the job has one. */
function repository(before: Record<string, Buffer> = { [MAP]: png('old') }) {
	const remote = folder();
	git(remote, 'init', '--quiet', '--bare');
	const author = folder();
	git(author, 'init', '--quiet', '-b', 'topic');
	git(author, 'remote', 'add', 'origin', remote);
	for (const [path, bytes] of Object.entries(before)) put(author, path, bytes);
	put(author, 'app.ts', 'app');
	git(author, 'add', '.');
	git(author, 'commit', '--quiet', '-m', 'The change');
	git(author, 'push', '--quiet', 'origin', 'topic');
	const job = folder();
	git(root, 'clone', '--quiet', '--branch', 'topic', remote, job);
	return { remote, author, job, from: git(author, 'rev-parse', 'HEAD') };
}
/** What the capture handed on. */
const handed = (files: Record<string, string | Buffer>) => {
	const path = folder();
	for (const [name, bytes] of Object.entries(files)) put(path, name, bytes);
	return path;
};
const quiet = { log: () => {} };

describe('the job that commits the retaken pictures', () => {
	test('puts them on the branch as one commit of the bot, and starts what waited on that commit', async () => {
		const { remote, job, from } = repository();
		using hub = await gitHub(remote);
		const pictures = { [MAP]: png('new'), [HOME]: png('home'), [LANDING]: webp('new') };
		const result = await finish({ branch: 'topic', from, number: '7', folder: handed(pictures), built: '42' }, { github: hub.github, git: gitIn(job), ...quiet });
		const commit = git(remote, 'rev-parse', 'topic');
		assert.deepEqual(result, { state: 'committed', sha: commit, commit, changed: 2 }, 'the landing page’s are no retaken ones');
		const { hasPictures } = asked({ cwd: remote }) as { hasPictures(sha: string): boolean };
		assert.deepEqual([hasPictures(commit), hasPictures(from)], [true, false], 'the workflows know the bot’s commit again');
		assert.deepEqual(git(remote, 'log', '--format=%an|%P|%s', '-1', 'topic').split('|'), [BOT, from, 'chore(screenshots): retake demo screenshots']);
		assert.deepEqual(git(remote, 'diff', '--name-only', from, commit).split('\n').sort(), Object.keys(pictures).sort());
		const kept = spawnSync('git', ['cat-file', 'blob', `${commit}:${MAP}`], { cwd: remote }).stdout;
		assert.ok(kept.equals(png('new')), 'byte for byte');
		// The landing page had no run, but its pictures changed.
		assert.deepEqual(hub.started, ['web-app.yml', 'android-ci.yml', 'landing-page.yml'].map((workflow) => ({ workflow, ref: 'topic', inputs: { pr: '7', commit, ...(workflow === 'android-ci.yml' ? { built: '42' } : {}) } })));
		assert.deepEqual(hub.said, ['Web compatibility gate', 'Android CI', 'Landing Page'].map((name) => `${commit} ${name}: pending`));
	});

	test('a workflow that does not start stands on the pull request as an error, the others start, and the step is red', async () => {
		const { remote, job, from } = repository();
		using hub = await gitHub(remote, {}, { refused: 'web-app.yml' });
		const result = await finish({ branch: 'topic', from, number: '7', folder: handed({ [MAP]: png('new') }) }, { github: hub.github, git: gitIn(job), ...quiet });
		assert.equal(result.state, 'failed');
		assert.match(result.reason!, /^These checks did not start: Web compatibility gate \(.*500/);
		assert.deepEqual(hub.said, [`${result.commit} Web compatibility gate: pending`, `${result.commit} Web compatibility gate: error`, `${result.commit} Android CI: pending`]);
		assert.deepEqual(hub.started.map((s) => s.workflow), ['android-ci.yml']);
	});

	test('starts what waited on the author’s commit when no picture is another, or the capture failed', async () => {
		for (const [job, state] of [
			[{ folder: handed({ [MAP]: png('old') }) }, 'unchanged'],
			[{ folder: join(root, 'nothing handed on') }, 'unchanged'],
			[{ folder: handed({ [MAP]: png('new') }), failed: 'Some web screens could not be taken' }, 'failed']
		] as const) {
			const { remote, job: cwd, from } = repository();
			using hub = await gitHub(remote);
			const result = await finish({ branch: 'topic', from, number: '7', ...job }, { github: hub.github, git: gitIn(cwd), ...quiet });
			assert.equal(result.state, state);
			assert.equal(result.reason, 'failed' in job ? job.failed : undefined);
			assert.equal(git(remote, 'rev-parse', 'topic'), from, 'no commit');
			assert.deepEqual(hub.started.map((s) => [s.workflow, s.inputs.commit]), [['web-app.yml', from], ['android-ci.yml', from]]);
		}
	});

	test('on the author’s commit it starts only what waited and was not started before', async () => {
		const { remote, job: cwd, from } = repository();
		const ran = { 'web-app.yml': [began('in_progress'), waited], 'android-ci.yml': [began('completed', 'success'), waited], 'landing-page.yml': [began('completed', 'cancelled'), waited], 'codegen.yml': [tested] };
		using hub = await gitHub(remote, {}, { ran });
		assert.equal((await finish({ branch: 'topic', from, number: '7', folder: join(root, 'none') }, { github: hub.github, git: gitIn(cwd), ...quiet })).state, 'unchanged');
		assert.deepEqual(hub.started.map((s) => s.workflow), ['landing-page.yml']);
	});

	test('GitHub failing for a moment stops nothing; failing for good, the step is red with the reason and starts what it can', async () => {
		for (const [fails, state, reason] of [[2, 'unchanged', undefined], [Infinity, 'failed', 'GitHub answered 502 to pulls/7']] as const) {
			const { remote, job: cwd, from } = repository();
			using hub = await gitHub(remote, {}, { fails });
			const result = await finish({ branch: 'topic', from, number: '7', folder: join(root, 'none') }, { github: hub.github, git: gitIn(cwd), ...quiet });
			assert.deepEqual([result.state, result.reason, result.sha], [state, reason, from]);
			assert.equal(hub.started.length, 2);
		}
	});

	test('drops them when somebody pushed meanwhile, before its own push or in the middle of it, and starts nothing', async () => {
		for (const late of [false, true]) {
			const { remote, author, job, from } = repository();
			using hub = await gitHub(remote);
			const push = () => {
				put(author, 'app.ts', 'more');
				git(author, 'commit', '--quiet', '-am', 'Another change');
				git(author, 'push', '--quiet', 'origin', 'topic');
			};
			if (!late) push();
			const tools = gitIn(job) as { commit(...of: unknown[]): string };
			const commit = (...of: unknown[]) => {
				if (late) push();
				return tools.commit(...of);
			};
			const result = await finish({ branch: 'topic', from, number: '7', folder: handed({ [MAP]: png('new') }) }, { github: hub.github, git: { ...tools, commit }, ...quiet });
			assert.equal(result.state, 'moved');
			assert.equal(git(remote, 'rev-parse', 'topic'), git(author, 'rev-parse', 'HEAD'), 'the newer commit stands');
			assert.deepEqual(hub.started, []);
		}
	});

	test('does nothing for a pull request that conflicts with its base, or is closed', async () => {
		for (const [pull, state] of [[{ mergeable: false }, 'conflicts'], [{ state: 'closed', mergeable: false }, 'closed']] as const) {
			const { remote, job, from } = repository();
			using hub = await gitHub(remote, pull);
			assert.equal((await finish({ branch: 'topic', from, number: '7', folder: handed({ [MAP]: png('new') }) }, { github: hub.github, git: gitIn(job), ...quiet })).state, state);
			assert.equal(git(remote, 'rev-parse', 'topic'), from);
			assert.deepEqual(hub.started, []);
		}
	});

	test('says how large too many pictures are and how to commit them, which it then does when started by hand', async () => {
		const { remote, job, from } = repository();
		using hub = await gitHub(remote);
		const work = { branch: 'topic', from, number: '7', folder: handed({ [MAP]: png('n'.repeat(1_500_000)) }), most: 1_000_000 };
		const refused = await finish(work, { github: hub.github, git: gitIn(job), ...quiet });
		assert.equal(refused.state, 'too-big');
		assert.match(refused.reason!, /^1 pictures changed, 1\.5 MB: more than the 1\.0 MB .*Screenshots by hand on topic$/);
		assert.equal(git(remote, 'rev-parse', 'topic'), from);
		assert.equal(hub.started.length, 2, 'the other checks run all the same');
		assert.equal((await finish({ ...work, byHand: true }, { github: hub.github, git: gitIn(job), ...quiet })).state, 'committed');
	});

	test('started by hand, it starts the pull request’s checks that still wait, whose own run may have been stopped', async () => {
		const { remote, job, from } = repository();
		using hub = await gitHub(remote, {}, { ran: { 'web-app.yml': [waited], 'android-ci.yml': [tested] } });
		const work = { branch: 'topic', from, folder: handed({ [MAP]: png('old') }), byHand: true };
		assert.equal((await finish({ ...work, number: '7' }, { github: hub.github, git: gitIn(job), ...quiet })).state, 'unchanged');
		assert.deepEqual(hub.started.splice(0).map((s) => s.workflow), ['web-app.yml']);
		assert.equal((await finish({ ...work, number: '', folder: handed({ [MAP]: png('new') }) }, { github: hub.github, git: gitIn(job), ...quiet })).state, 'committed');
		assert.deepEqual(hub.started, [], 'a branch without a pull request has none');
	});

	test('takes whole pictures at the pictures’ places and nothing else; one bad file and no picture is committed', async () => {
		assert.deepEqual(picturesIn(handed({ [MAP]: png('a'), [HOME]: png('b'), [LANDING]: webp('c') })).map((p) => p.path), [HOME, MAP, LANDING]);
		const bad: [string, string | Buffer, RegExp][] = [
			['.github/workflows/web-app.yml', 'on: push', /no picture has that place/],
			['web/apps/consumer/tools/screenshots/capture-screenshots.ts', 'evil()', /no picture has that place/],
			['web/apps/consumer/tools/screenshots/it/mobile/dark/evil.sh', '#!/bin/sh', /no picture has that place/],
			['web/apps/consumer/src/lib/it/dark/Screenshot_Map.png', png('a'), /no picture has that place/],
			['android/tools/screenshots/en/light/Screenshot_Home.png/Screenshot_A.png', png('a'), /no picture has that place/],
			[MAP, '#!/bin/sh', /no whole picture/],
			[MAP, Buffer.concat([png('a'), Buffer.from('#!/bin/sh')]), /no whole picture/],
			[MAP, png('a').subarray(0, -4), /no whole picture/],
			[MAP, webp('a'), /no whole picture/],
			[LANDING, png('a'), /no whole picture/],
			[MAP, png('n'.repeat(MOST.picture)), /a picture at most/]
		];
		for (const [path, bytes, why] of bad) assert.throws(() => picturesIn(handed({ [path]: bytes })), why, path);
		const { remote, job, from } = repository();
		using hub = await gitHub(remote);
		const result = await finish({ branch: 'topic', from, number: '7', folder: handed({ [HOME]: png('b'), [MAP]: 'no picture' }) }, { github: hub.github, git: gitIn(job), ...quiet });
		assert.equal(result.state, 'failed');
		assert.equal(git(remote, 'rev-parse', 'topic'), from);
	});

	test('takes no link', { skip: process.platform === 'win32' && 'links need rights on Windows' }, () => {
		const path = handed({ secret: 'secret' });
		mkdirSync(join(path, dirname(MAP)), { recursive: true });
		symlinkSync(join(path, 'secret'), join(path, MAP));
		rmSync(join(path, 'secret'));
		assert.throws(() => picturesIn(path), /no plain file/);
	});
});

describe('what a workflow’s run is for', () => {
	const pull = (more: Record<string, unknown> = {}) => ({ number: 7, state: 'open', mergeable: true, head: { sha: 'h', ref: 'topic', repo: { full_name: 'o/r' } }, base: { sha: 'b', ref: 'main' }, labels: [], ...more });
	const plan = (parts: string[]) => ({ web: { shots: parts.map(() => 'Screenshot_Map'), pictures: parts.length, parts }, android: { shots: [], pictures: 0, parts: [] } });
	const ask = (parts: string[], more: Record<string, unknown> = {}) => ({ hasPictures: () => false, plan: () => plan(parts), pull: () => pull(), mergeOf: () => undefined, ...more });
	const event = (of = pull(), more: Record<string, unknown> = {}) => ({ eventName: 'pull_request', event: { pull_request: of }, actor: 'someone', attempt: 1, sha: 'merge', repository: 'o/r', commit: '', number: '', ...more });

	test('a pull request’s run waits when its change alters screens, a draft’s too, and else goes on at once', async () => {
		assert.equal((await runOf(event(pull({ draft: true })), ask(['1/1']))).wait, WAITS);
		const goesOn = await runOf(event(), ask([]));
		assert.deepEqual([goesOn.wait, goesOn.pr, goesOn.own], ['', '7', true]);
	});

	test('it waits for no pictures that will not come: a fork’s, a nav one’s, when nobody can tell, on the bot’s own commit', async () => {
		const fork = await runOf(event(pull({ head: { sha: 'h', repo: { full_name: 'other/r' } } })), ask(['1/1']));
		assert.deepEqual([fork.wait, fork.own], ['', false]);
		assert.match(fork.web, /Screenshot_Map/, 'the names are told all the same');
		assert.equal((await runOf(event(pull({ labels: [{ name: 'nav' }] })), ask(['1/1']))).wait, '');
		const untold = await runOf(event(), ask([], { plan: () => { throw Error('no such commit'); } }));
		assert.deepEqual([untold.wait, untold.unplanned], ['', 'no such commit']);
		const bot = await runOf(event(), ask(['1/1'], { hasPictures: () => true }));
		assert.deepEqual([bot.wait, bot.web], ['', ''], 'no pictures after the bot’s');
	});

	test('run again by a person it does not wait; the runs GitHub makes for the bot’s commit do nothing', async () => {
		assert.equal((await runOf(event(pull(), { attempt: 2 }), ask(['1/1']))).wait, '');
		assert.equal((await runOf(event(pull(), { actor: BOT }), ask([], { hasPictures: () => true }))).wait, STARTED);
		// A pull request the bot itself opened (resources.yml), approved by a person.
		assert.equal((await runOf(event(pull(), { actor: BOT }), ask([]))).wait, '');
	});

	test('started for a commit, it tests that commit of the pull request merged with its base, or does nothing once the branch has moved on', async () => {
		const byHand = { eventName: 'workflow_dispatch', event: {}, actor: BOT, attempt: 1, sha: 'h', repository: 'o/r', commit: 'h', number: '7' };
		const run = await runOf(byHand, ask([], { mergeOf: () => 'm' }));
		assert.deepEqual([run.wait, run.pr, run.own, run.commit], ['', '7', true, 'm']);
		assert.equal((await runOf({ ...byHand, sha: 'newer' }, ask([]))).wait, MOVED_ON);
		for (const other of [{ mergeable: false }, { state: 'closed' }, { head: { sha: 'newer', repo: { full_name: 'o/r' } } }, { head: { sha: 'h', repo: { full_name: 'other/r' } } }])
			await assert.rejects(runOf(byHand, ask([], { pull: () => pull(other) })), /#7/, JSON.stringify(other));
		assert.equal((await runOf({ ...byHand, commit: '', number: '' }, ask([]))).pr, '', 'by hand, for no pull request');
	});

	test('the merge is the one of this very commit, awaited; where it has nothing else the branch is tested itself', async () => {
		const id = (letter: string) => letter.repeat(40);
		const [HEAD, BASE, MERGE, OLD] = [id('a'), id('b'), id('c'), id('d')] as [string, string, string, string];
		const tested = async (treeOfMerge: string, readyAfter: number) => {
			let looks = 0;
			const server = createServer((request, response) => {
				const path = request.url!.replace('/repos/o/r/', '');
				const commits: Record<string, unknown> = {
					[MERGE]: { sha: MERGE, parents: [{ sha: BASE }, { sha: HEAD }], tree: { sha: treeOfMerge } },
					[OLD]: { sha: OLD, parents: [{ sha: BASE }, { sha: id('e') }], tree: { sha: 'old' } },
					[HEAD]: { sha: HEAD, parents: [{ sha: id('e') }], tree: { sha: 'branch' } }
				};
				const answer = path === 'pulls/7' ? pull({ merge_commit_sha: ++looks > readyAfter ? MERGE : OLD }) : commits[path.replace('git/commits/', '')];
				response.writeHead(answer ? 200 : 404).end(JSON.stringify(answer ?? {}));
			});
			await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
			const log: string[] = [];
			const hub = asked({ repository: 'o/r', token: 't', api: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, wait: 1, log: (line: string) => log.push(line) }) as { mergeOf(of: unknown, sha: string): Promise<string | undefined> };
			try {
				return [await hub.mergeOf(pull({ merge_commit_sha: OLD }), HEAD), log.at(-1)];
			} finally {
				server.close();
			}
		};
		assert.deepEqual(await tested('both', 2), [MERGE, `Tested: ${MERGE}, ${HEAD} merged with main (${BASE})`]);
		assert.deepEqual(await tested('branch', 0), [undefined, `Tested: ${HEAD}, which has all of main`]);
		assert.deepEqual(await tested('both', Infinity), [undefined, `Tested: ${HEAD}, the branch as it is: GitHub has no merge of it with main`]);
	});
});

describe('the workflows', () => {
	const files = new URL('../../../../.github/workflows/', import.meta.url);
	const textOf = (name: string) => readFileSync(new URL(name, files), 'utf8').replaceAll('\r\n', '\n');
	const jobsOf = (text: string) => new Map(`\n${text.split('\njobs:\n')[1]!}`.split(/(?=\n  [a-z][\w-]*:\n)/).filter((block) => /^\n  [a-z][\w-]*:\n/.test(block)).map((block) => [/^\n  ([\w-]+):/.exec(block)![1]!, block]));

	test('only the job that commits may write to the repository, and it installs and runs nothing of the capture’s', () => {
		const text = textOf('screenshots.yml');
		assert.match(text, /\npermissions:\n  contents: read\n/);
		const jobs = jobsOf(text);
		assert.deepEqual([...jobs].filter(([, block]) => /(contents|actions): write/.test(block)).map(([id]) => id), ['commit']);
		const commit = jobs.get('commit')!;
		assert.deepEqual([...commit.matchAll(/^ {8}run: (.*)$/gm)].map((m) => m[1]), ['node .github/actions/commit-pictures/commit.mjs']);
		for (const script of ['commit-pictures/commit.mjs', 'pull-request/run.mjs']) assert.doesNotMatch(readFileSync(new URL(`../actions/${script}`, files), 'utf8'), /from '(?!node:|\.\.\/pull-request\/run\.mjs)|import\(/, script);
		// Everywhere else the token is not left behind for the code that runs.
		for (const [id, block] of jobs) if (id !== 'commit') for (const step of block.split('uses: actions/checkout@v4').slice(1)) assert.match(step.split('\n      - ')[0]!, /persist-credentials: false/, id);
		assert.doesNotMatch(text, /create-pull-request|branches: \[main\]/, 'no pull request of its own for main');
	});

	test('each that waits can be started for a commit, does nothing but wait meanwhile, and stands in nobody’s way', () => {
		for (const [file, context] of Object.entries(STATUS)) {
			const text = textOf(file);
			const jobs = jobsOf(text);
			const first = [...jobs].find(([, block]) => block.includes('uses: ./.github/actions/pull-request\n'))![0];
			assert.match(text, /\n  workflow_dispatch:\n    inputs:\n      pr:\n[\s\S]*?\n      commit:\n/, file);
			const group = /\n  group: (.*)\n/.exec(text)![1]!;
			for (const alone of ["github.event_name == 'pull_request' && github.actor == 'github-actions[bot]' && github.run_id", 'inputs.commit && inputs.commit != github.sha && github.run_id', 'inputs.pr']) assert.ok(group.includes(alone), `${file}: ${alone}`);
			// Every job but the first says when it goes on: by the wait itself, by `web`, or by needing one that does.
			const held = new Set<string>();
			for (let more = true; more; ) {
				more = false;
				for (const [id, block] of jobs) {
					const condition = /\n    if: (.*)/.exec(block)?.[1] ?? '';
					const needs = /\n    needs: (.*)/.exec(block)?.[1] ?? '';
					const itself = condition.includes(`${first}.outputs.wait == ''`) || /outputs\.(web|compat) == 'true'|outputs\.commit != ''/.test(condition);
					const byNeed = [...held].some((h) => (!/always\(\)|cancelled\(\)/.test(condition) && needs.replace(/[[\]]/g, '').split(', ').includes(h)) || new RegExp(`needs\\.${h}\\.(result == 'success'|outputs\\.[\\w-]+ != '')`).test(condition));
					if (!held.has(id) && (itself || byNeed)) more = !!held.add(id);
				}
			}
			const free = [...jobs.keys()].filter((id) => !held.has(id) && id !== first);
			assert.deepEqual(free, file === 'web-app.yml' ? ['verified', 'cleanup-preview', 'accepted', 'release'] : ['waits'], file);
			// GitHub counts none of a started run's jobs on the pull request: a commit status says how it ended.
			const status = jobs.get('status')!;
			assert.ok(status.includes(`-f context='${context}'`) && status.includes(`if: always() && inputs.pr && needs.${first}.outputs.wait == ''`), file);
			assert.match(status, /\n    permissions:\n      statuses: write\n    steps:/, file);
			// What is tested is the commit the first job names, in every job.
			for (const [id, block] of jobs) if ((held.has(id) || id === 'verified') && !block.includes('name: production')) for (const step of block.split('uses: actions/checkout@v4').slice(1)) assert.match(step.split('\n      - ')[0]!, new RegExp(`ref: \\$\\{\\{ needs\\.${first}\\.outputs\\.commit \\}\\}`), `${file} ${id}`);
		}
		for (const file of ['web-compatibility-group.yml', 'web-compatibility-prototypes.yml']) assert.match(textOf(file), /uses: actions\/checkout@v4\n        with:\n          ref: \$\{\{ inputs\.commit \}\}\n/, file);
	});

	test('nothing leaves the waiting checks behind: a run by hand stops no pull request’s, and a plan that broke off is followed by the start', () => {
		const text = textOf('screenshots.yml');
		assert.match(text, /\n  cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}\n/);
		const commit = jobsOf(text).get('commit')!;
		assert.match(commit, /needs\.plan\.result == 'failure' && github\.event\.pull_request\.head\.repo\.full_name == github\.repository/);
		for (const left of ["outputs.from || github.event.pull_request.head.sha", 'outputs.branch || github.event.pull_request.head.ref', 'outputs.pr || github.event.pull_request.number', "'Which screens to retake could not be told'"]) assert.ok(commit.includes(left), left);
		assert.ok(text.includes(`started: \${{ steps.run.outputs.wait == '${STARTED}' }}`));
	});

	test('the emulator starts while the app builds, and its job ends with the build', { skip: process.platform === 'win32' && 'it is a script of the Linux runners' }, () => {
		const jobs = jobsOf(textOf('screenshots.yml'));
		const [, artifact, builder, path] = /await\.sh (\S+) "(.*)" (\S+)\n/.exec(jobs.get('android')!)!;
		const build = jobs.get('android-build')!;
		assert.ok(build.includes(`\n    name: ${builder}\n`) && build.includes(`\n          name: ${artifact}\n          path: ${path}\n`), 'the names of the job and of what it hands on');
		assert.doesNotMatch(/\n    needs: (.*)/.exec(jobs.get('android')!)![1]!, /android-build/);

		const bin = folder();
		const wait = (...answers: string[]) => {
			rmSync(join(bin, 'asked'), { force: true });
			// gh, whose answers to each look come one after the other.
			writeFileSync(join(bin, 'gh'), `#!/bin/bash\ncd "$(dirname "$0")"\nif [ "$1" = run ]; then echo "$*" > taken; exit; fi\necho >> asked\ncase $(wc -l < asked) in\n${answers.map((a, i) => `${i + 1}) ${a} ;;`).join('\n')}\nesac\n`, { mode: 0o755 });
			rmSync(join(bin, 'taken'), { force: true });
			const { status } = spawnSync('bash', [fileURLToPath(new URL('../actions/await-artifact/await.sh', files)), 'apk', 'Build', 'out'], { env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '5', EVERY: '0' }, timeout: 20_000 });
			return [status, existsSync(join(bin, 'taken'))];
		};
		const say = (conclusion: string | null) => `echo '${JSON.stringify({ jobs: [{ name: 'Other', conclusion: 'failure' }, { name: 'Build', conclusion }] })}'`;
		assert.deepEqual(wait(say(null), 'exit 1', say('success')), [0, true], 'one look GitHub does not answer is no end');
		assert.deepEqual(wait(say(null), say('failure')), [1, false]);
	});

	test('the plan finds a match early in a long list too: under pipefail, grep -q breaks the pipe and says there is none', () => {
		assert.doesNotMatch(textOf('screenshots.yml'), /\|\s*grep -\w*q/);
	});

	test('earlier runs are compared with the files this run tests, which are not the branch’s alone', () => {
		const step = textOf('web-app.yml').split('\n      - ').find((s) => s.includes('run: node src/cli/matrix.ts'))!;
		assert.ok(step.includes('\n          MYBICOCCA_TESTED: ${{ needs.changes.outputs.commit || github.sha }}\n'));
	});

	test('a run that judged nothing has no gate, and one that tested a merge names it', () => {
		const jobs = jobsOf(textOf('web-app.yml'));
		assert.ok(jobs.get('verified')!.includes(`\n    name: \${{ needs.changes.outputs.wait || '${GATE_JOB}' }}\n`));
		assert.equal(STATUS['web-app.yml'], GATE_JOB, 'the status has the gate’s name');
		assert.ok(jobs.get('merged')!.includes(`\n    name: "${MERGED_JOB}\${{ needs.changes.outputs.commit }}"\n`));
	});

	test('every job that publishes something live runs on main only, whatever started it', () => {
		const LIVE = /environment:\s+(name: )?production|wrangler deploy(?! --dry-run)|npm run deploy|wrangler secret put|wrangler rollback|action-gh-release|gh release (create|edit|delete)/;
		const publishing = readdirSync(files).filter((file) => file.endsWith('.yml')).flatMap((file) =>
			[...jobsOf(textOf(file))].filter(([, block]) => LIVE.test(block.replace(/^\s*#.*$/gm, ''))).map(([id, block]) => ({ job: `${file} ${id}`, block })));
		assert.deepEqual(publishing.map(({ job }) => job).sort(), [
			'landing-page.yml deploy',
			'nightly.yml nightly',
			'web-app-rollback.yml rollback',
			'web-app.yml release'
		]);
		for (const { job, block } of publishing) {
			// A rollback is started by hand alone, and puts back a version that was live before.
			if (job.startsWith('web-app-rollback.yml')) continue;
			let condition = /\n    if: (.*)/.exec(block)?.[1] ?? '';
			// What stands in brackets can only narrow it further, so an "or" may stand there alone.
			for (let before = ''; before !== condition; ) [before, condition] = [condition, condition.replace(/\([^()]*\)/g, '')];
			assert.ok(!condition.includes('||') && condition.replace(/\$\{\{|\}\}/g, '').split('&&').some((part) => part.trim() === "github.ref == 'refs/heads/main'"), `${job}: ${condition}`);
		}
		assert.match(textOf('web-app-rollback.yml'), /\non:\n  workflow_dispatch:\n(?!  \w)/);
	});

	test('a fork’s page and one with conflicts are made from main’s files, never from the pull request’s', () => {
		const outside = jobsOf(textOf('pr-page.yml')).get('outside')!;
		assert.deepEqual([...outside.matchAll(/ref: (.*)/g)].map((m) => m[1]), ['${{ github.event.repository.default_branch }}']);
		for (const file of readdirSync(files)) if (file !== 'pr-page.yml') assert.doesNotMatch(textOf(file), /pull_request_target/, file);
	});
});
