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
import { askingGitHub, BOT, TITLE, WAITS } from '../pull-request/run.mjs';

/**
 * The workflows that wait for the pictures (.github/actions/pull-request), and the commit status each has on a pull
 * request: GitHub counts no job of a run started this way there, so each says how it ended in its job `status`.
 */
export const STATUS = { 'web-app.yml': 'Web compatibility gate', 'android-ci.yml': 'Android CI', 'landing-page.yml': 'Landing Page', 'codegen.yml': 'Codegen' };
const EMAIL = '41898282+github-actions[bot]@users.noreply.github.com';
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
 *   capture failed, or ''), byHand, built (the run whose build Android CI takes over, or ''), most}
 * @returns {state, sha, commit, changed, reason}: what the page says (links/screenshots.json)
 */
export async function finish({ branch, from, number, folder, failed = '', byHand = false, built = '', most = MOST.commit }, { github, git, log = console.log }) {
	/** The commit that stands: the author's until the pictures' is on the branch. */
	let made = { sha: from, changed: 0 };
	/** Starts what waited, each whatever became of the others; says which did not start. */
	const start = async (pictures = []) => {
		if (!number) return [];
		const missing = [];
		for (const [workflow, name] of Object.entries(STATUS)) {
			try {
				if (!(await (made.commit ? github.ran(workflow, from) : github.waits(workflow, from))) && !(workflow === 'landing-page.yml' && pictures.some((p) => LANDING.test(p.path)))) continue;
				await github.say(made.sha, workflow, name, 'pending', 'Running').catch((error) => log(`${name}: ${error.message}`));
				await github.start(workflow, branch, { pr: String(number), commit: made.sha, ...(built && workflow === 'android-ci.yml' ? { built } : {}) });
				log(`Started ${workflow} on ${made.sha}`);
			} catch (error) {
				missing.push(`${name} (${error.message})`);
				await github.say(made.sha, workflow, name, 'error', 'It did not start').catch(() => {});
			}
		}
		return missing;
	};
	const end = async (state, reason, pictures) => {
		const missing = await start(pictures);
		if (missing.length) return { state: 'failed', ...made, reason: [reason, `These checks did not start: ${missing.join(', ')}`].filter(Boolean).join('. ') };
		return { state, ...made, ...(reason ? { reason } : {}) };
	};
	try {
		const pull = number ? await github.pull(number) : undefined;
		if (pull && pull.state !== 'open') return { state: 'closed', ...made };
		if (git.head(branch) !== from) return { state: 'moved', ...made };
		if (pull?.mergeable === false) return { state: 'conflicts', ...made, reason: `It conflicts with ${pull.base.ref}` };
		if (failed) return await end('failed', failed);
		const pictures = picturesIn(folder);
		const size = pictures.reduce((sum, p) => sum + p.size, 0);
		if (size > most && !byHand)
			return await end('too-big', `${pictures.length} pictures changed, ${megabytes(size)}: more than the ${megabytes(most)} committed unasked. To commit them, run the workflow Screenshots by hand on ${branch}`);
		const commit = git.commit(from, pictures);
		if (!commit) return await end('unchanged');
		if (!git.push(commit, branch)) {
			if (git.head(branch) !== from) return { state: 'moved', ...made };
			return await end('failed', `GitHub did not take the commit with the pictures on ${branch}`);
		}
		log(`Committed ${pictures.length} pictures, ${megabytes(size)}: ${commit}`);
		// The landing page's are made from these: they were not retaken, and are not counted.
		made = { sha: commit, commit, changed: pictures.filter((p) => !LANDING.test(p.path)).length };
		if (number && !(await github.has(branch, commit))) return { state: 'failed', ...made, reason: `The other checks did not start: GitHub does not show ${commit} on ${branch}` };
		return await end('committed', undefined, pictures);
	} catch (error) {
		return end('failed', error.message);
	}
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
			const env = { ...process.env, GIT_AUTHOR_NAME: BOT, GIT_AUTHOR_EMAIL: EMAIL, GIT_COMMITTER_NAME: BOT, GIT_COMMITTER_EMAIL: EMAIL };
			return say(['commit-tree', tree, '-p', from, '-m', TITLE], { env });
		},
		/** Never forced: GitHub refuses it when the branch has moved on. */
		push: (commit, branch) => run(['push', '--quiet', remote, `${commit}:refs/heads/${branch}`], { stdio: ['ignore', 'inherit', 'inherit'] }).status === 0
	};
}

export function gitHubOf({ repository, token, api = 'https://api.github.com', site = 'https://github.com', wait = 3000 }) {
	const ask = askingGitHub({ repository, token, api, wait });
	const until = async (look, ok) => {
		for (let i = 0; ; i++) {
			const found = await look();
			if (ok(found) || i === 20) return found;
			await delay(wait);
		}
	};
	/** The runs of a workflow for the pull request at a commit, newest first: GitHub's own and those started here. */
	const runsAt = async (workflow, sha) => (await ask(`actions/workflows/${workflow}/runs?head_sha=${sha}&per_page=100`)).workflow_runs.filter((r) => r.event === 'pull_request' || (r.event === 'workflow_dispatch' && r.actor?.login === BOT));
	return {
		pull: (number) => until(() => ask(`pulls/${number}`), (p) => p.mergeable !== null),
		/** Whether GitHub shows the commit as the branch's newest: a run started before that would stand on the older one. */
		has: async (branch, commit) => (await until(() => ask(`git/ref/heads/${branch}`), (r) => r.object.sha === commit)).object.sha === commit,
		/** Whether the workflow ran for the pull request at this commit. */
		ran: async (workflow, sha) => (await runsAt(workflow, sha)).length > 0,
		/** Whether its run there ended waiting for the pictures, and none started since is going or has passed. */
		async waits(workflow, sha) {
			const runs = await runsAt(workflow, sha);
			if (runs.some((r) => r.event === 'workflow_dispatch' && (r.status !== 'completed' || r.conclusion === 'success'))) return false;
			const [run] = runs.filter((r) => r.event === 'pull_request');
			if (!run) return false;
			// Its first job tells: GitHub lists the others when that has ended, skipped or not.
			const { jobs } = await until(() => ask(`actions/runs/${run.id}/jobs?per_page=100`), (found) => found.jobs.length > 1);
			return jobs.length < 2 || jobs.some((j) => j.name === WAITS && j.conclusion !== 'skipped');
		},
		start: (workflow, ref, inputs) => ask(`actions/workflows/${workflow}/dispatches`, { ref, inputs }),
		say: (sha, workflow, context, state, description) => ask(`statuses/${sha}`, { state, context, description, target_url: `${site}/${repository}/actions/workflows/${workflow}` })
	};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const env = process.env;
	const result = await finish(
		{ branch: env.BRANCH, from: env.FROM, number: env.NUMBER, folder: env.PICTURES, failed: env.FAILED, byHand: env.GITHUB_EVENT_NAME === 'workflow_dispatch', built: env.BUILT },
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
