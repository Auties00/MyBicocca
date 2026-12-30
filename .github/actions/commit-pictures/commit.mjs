// The end of screenshots.yml, in its one job that may write: the retaken pictures as one commit on the branch, then the
// pull request's other workflows, which waited for it. Plain Node and git, no packages; it runs nothing of what the
// capture made, whose files are only looked at.
//
// The branch is never forced, and never moved past a commit somebody pushed meanwhile: the pictures are dropped then,
// since the newer push has a run of its own. Nothing starts for a pull request that conflicts or is closed.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { crc32 } from 'node:zlib';

/**
 * The workflows that wait for the pictures (.github/actions/pull-request), and the commit status each has on a pull
 * request: GitHub counts no job of a run started this way there, so each says how it ended in its job `status`.
 */
export const STATUS = { 'web-app.yml': 'Web compatibility gate', 'android-ci.yml': 'Android CI', 'landing-page.yml': 'Landing Page', 'codegen.yml': 'Codegen' };
const BOT = { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' };
const MB = 1e6;
/** The largest picture taken, and the largest commit unless a person asked for it by hand: all 1047 have 273 MB. */
export const MOST = { picture: 4 * MB, commit: 400 * MB };

const LANDING = /^web\/landing-page\/src\/assets\/screens\/(?:[a-z0-9-]+\/)+[a-z0-9-]+\.webp$/;
const SCREENS = /^(?:android|web\/apps\/consumer)\/tools\/screenshots\/(?:[a-z0-9-]+\/){2,3}Screenshot_\w+\.png$/;

/** Whether the bytes are one whole PNG and nothing after it. */
export function isPng(bytes) {
	if (bytes.length < 57 || bytes.subarray(0, 8).toString('latin1') !== '\x89PNG\r\n\x1a\n') return false;
	for (let at = 8, first = true; at + 12 <= bytes.length; first = false) {
		const length = bytes.readUInt32BE(at);
		const type = bytes.toString('latin1', at + 4, at + 8);
		const end = at + 12 + length;
		if (end > bytes.length || crc32(bytes.subarray(at + 4, end - 4)) !== bytes.readUInt32BE(end - 4)) return false;
		if (first !== (type === 'IHDR')) return false;
		if (type === 'IEND') return end === bytes.length;
		at = end;
	}
	return false;
}

/** Whether the bytes are one whole WebP. */
export const isWebp = (bytes) => bytes.length > 20 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP' && bytes.readUInt32LE(4) + 8 === bytes.length;

/** The pictures of a folder laid out as the repository; an error names the first file that is none of them. */
export function picturesIn(folder) {
	const found = [];
	const look = (inside) => {
		for (const name of readdirSync(join(folder, inside)).sort()) {
			const path = inside ? `${inside}/${name}` : name;
			const stat = lstatSync(join(folder, path));
			if (stat.isDirectory()) {
				look(path);
				continue;
			}
			const no = (why) => Error(`${JSON.stringify(path.slice(0, 200))} is not taken: ${why}`);
			if (!stat.isFile()) throw no('it is no plain file');
			if (!SCREENS.test(path) && !LANDING.test(path)) throw no('no picture has that place');
			if (stat.size > MOST.picture) throw no(`it has ${megabytes(stat.size)}, a picture at most ${megabytes(MOST.picture)}`);
			const bytes = readFileSync(join(folder, path));
			if (!(LANDING.test(path) ? isWebp(bytes) : isPng(bytes))) throw no('it is no whole picture');
			found.push({ path, file: join(folder, path), size: stat.size });
		}
	};
	if (existsSync(folder)) look('');
	return found;
}

const megabytes = (bytes) => `${(bytes / MB).toFixed(1)} MB`;

/**
 * @param job {branch, from (the commit the pictures are of), number (the pull request's, or ''), folder, failed (why the
 *   capture failed, or ''), byHand, most}
 * @returns {state, sha, commit, changed, reason}: what the page says (links/screenshots.json)
 */
export async function finish({ branch, from, number, folder, failed = '', byHand = false, most = MOST.commit }, { github, git, log = console.log }) {
	const done = (state, more = {}) => ({ state, sha: from, changed: 0, ...more });
	const pull = number ? await github.pull(number) : undefined;
	if (pull && pull.state !== 'open') return done('closed');
	if (git.head(branch) !== from) return done('moved');
	if (pull?.mergeable === false) return done('conflicts', { reason: `It conflicts with ${pull.base.ref}` });
	const start = async (sha, pictures = []) => {
		// Nobody waited for a run started by hand that brought nothing.
		if (!number || (byHand && sha === from)) return;
		const ran = await github.workflowsAt(from);
		for (const [workflow, name] of Object.entries(STATUS)) {
			if (!ran.has(workflow) && !(workflow === 'landing-page.yml' && pictures.some((p) => LANDING.test(p.path)))) continue;
			await github.say(sha, workflow, name, 'pending', 'Running');
			try {
				await github.start(workflow, branch, { pr: String(number), commit: sha });
			} catch (error) {
				await github.say(sha, workflow, name, 'error', 'It did not start');
				throw error;
			}
			log(`Started ${workflow} on ${sha}`);
		}
	};
	const red = async (state, reason) => {
		await start(from);
		return done(state, { reason });
	};
	if (failed) return red('failed', failed);
	let pictures;
	try {
		pictures = picturesIn(folder);
	} catch (error) {
		return red('failed', error.message);
	}
	const size = pictures.reduce((sum, p) => sum + p.size, 0);
	if (size > most && !byHand)
		return red('too-big', `${pictures.length} pictures changed, ${megabytes(size)}: more than the ${megabytes(most)} committed unasked. To commit them, run the workflow Screenshots by hand on ${branch}`);
	const commit = git.commit(from, pictures);
	if (!commit) {
		await start(from);
		return done('unchanged');
	}
	if (!git.push(commit, branch)) {
		if (git.head(branch) !== from) return done('moved');
		return red('failed', `GitHub did not take the commit with the pictures on ${branch}`);
	}
	log(`Committed ${pictures.length} pictures, ${megabytes(size)}: ${commit}`);
	const made = { sha: commit, commit, changed: pictures.length };
	if (number && !(await github.has(branch, commit))) return done('failed', { ...made, reason: `The other checks did not start: GitHub does not show ${commit} on ${branch}` });
	try {
		await start(commit, pictures);
	} catch (error) {
		return done('failed', { ...made, reason: `The other checks did not all start: ${error.message}` });
	}
	return done('committed', made);
}

export function gitIn(cwd, remote = 'origin') {
	const run = (args, options = {}) => spawnSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd, encoding: 'utf8', maxBuffer: 1 << 26, ...options });
	const say = (args, options) => {
		const { status, stdout, stderr } = run(args, options);
		if (status !== 0) throw Error(`git ${args[0]}: ${stderr.trim()}`);
		return stdout.trim();
	};
	return {
		head: (branch) => say(['ls-remote', remote, `refs/heads/${branch}`]).split('\t')[0],
		/** One commit on `from` with these pictures; undefined when it has them all already. */
		commit(from, pictures) {
			say(['read-tree', from]);
			for (const { path, file } of pictures) say(['update-index', '--add', '--cacheinfo', `100644,${say(['hash-object', '-w', '--no-filters', '--', file])},${path}`]);
			const tree = say(['write-tree', '--missing-ok']);
			if (tree === say(['rev-parse', `${from}^{tree}`])) return undefined;
			const env = { ...process.env, GIT_AUTHOR_NAME: BOT.name, GIT_AUTHOR_EMAIL: BOT.email, GIT_COMMITTER_NAME: BOT.name, GIT_COMMITTER_EMAIL: BOT.email };
			return say(['commit-tree', tree, '-p', from, '-m', 'chore(screenshots): retake demo screenshots'], { env });
		},
		/** Never forced: GitHub refuses it when the branch has moved on. */
		push: (commit, branch) => run(['push', '--quiet', remote, `${commit}:refs/heads/${branch}`], { stdio: ['ignore', 'inherit', 'inherit'] }).status === 0
	};
}

export function gitHubOf({ repository, token, api = 'https://api.github.com', site = 'https://github.com', wait = 3000 }) {
	const ask = async (path, body) => {
		const answer = await fetch(`${api}/repos/${repository}/${path}`, {
			method: body ? 'POST' : 'GET',
			headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
			...(body ? { body: JSON.stringify(body) } : {})
		});
		if (!answer.ok) throw Error(`GitHub answered ${answer.status} to ${path.split('?')[0]}`);
		return answer.status === 204 ? undefined : answer.json();
	};
	const until = async (look, ok) => {
		for (let i = 0; ; i++) {
			const found = await look();
			if (ok(found) || i === 20) return found;
			await delay(wait);
		}
	};
	return {
		pull: (number) => until(() => ask(`pulls/${number}`), (p) => p.mergeable !== null),
		/** Whether GitHub shows the commit as the branch's newest: a run started before that would stand on the older one. */
		has: async (branch, commit) => (await until(() => ask(`git/ref/heads/${branch}`), (r) => r.object.sha === commit)).object.sha === commit,
		/** The files of the workflows that ran for a pull request's commit. */
		async workflowsAt(sha) {
			const { workflow_runs: runs } = await ask(`actions/runs?head_sha=${sha}&per_page=100`);
			return new Set(runs.filter((r) => r.event === 'pull_request' || r.event === 'workflow_dispatch').map((r) => r.path.split('@')[0].split('/').at(-1)));
		},
		start: (workflow, ref, inputs) => ask(`actions/workflows/${workflow}/dispatches`, { ref, inputs }),
		say: (sha, workflow, context, state, description) => ask(`statuses/${sha}`, { state, context, description, target_url: `${site}/${repository}/actions/workflows/${workflow}` })
	};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const env = process.env;
	const result = await finish(
		{ branch: env.BRANCH, from: env.FROM, number: env.NUMBER, folder: env.PICTURES, failed: env.FAILED, byHand: env.GITHUB_EVENT_NAME === 'workflow_dispatch' },
		{ github: gitHubOf({ repository: env.GITHUB_REPOSITORY, token: env.GH_TOKEN, api: env.GITHUB_API_URL }), git: gitIn(process.cwd()) }
	);
	console.log(JSON.stringify(result, undefined, '\t'));
	const links = { ...result, from: env.FROM, retaken: Number(env.RETAKEN) || 0, url: `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}` };
	appendFileSync(env.GITHUB_OUTPUT, `sha=${result.sha}\nlinks=${JSON.stringify(links)}\n`);
	if (result.state === 'failed' || result.state === 'too-big') {
		console.log(`::error title=Screenshots::${result.reason.replace(/%/g, '%25').replace(/[\r\n]+/g, ' ')}`);
		process.exitCode = 1;
	}
}
