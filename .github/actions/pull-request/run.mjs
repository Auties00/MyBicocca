// What a workflow's run is for, for its first job (action.yml). Plain Node, no packages: the job that may write to the
// repository loads it too (.github/actions/commit-pictures).
//
// The pictures come first: when a change alters screens, the other workflows' runs of the pull request end after this
// job, and screenshots.yml starts them again (workflow_dispatch) on the commit that has the new pictures. Every
// workflow asks the same question of the same commits, so all of them come to the same answer.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export const BOT = 'github-actions[bot]';
/** The jobs and the page say it with these words. */
export const WAITS = 'Waits for the screenshots';
export const STARTED = 'Started already by the screenshots';
export const MOVED_ON = 'The branch has moved on';
/** The bot's commits with pictures have this title. */
export const TITLE = 'chore(screenshots): retake demo screenshots';

/** Asks GitHub about the repository; an answer of 5xx, or none, is asked for again. */
export const askingGitHub = ({ repository, token, api = 'https://api.github.com', wait = 3000 }) => async (path, body) => {
	const once = () =>
		fetch(`${api}/repos/${repository}/${path}`, {
			method: body ? 'POST' : 'GET',
			headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' },
			...(body ? { body: JSON.stringify(body) } : {})
		}).catch((error) => ({ ok: false, status: `nothing (${error.message})`, again: true }));
	for (let i = 0; ; i++) {
		const answer = await once();
		if (answer.ok) return answer.status === 204 ? undefined : answer.json();
		if (i === 4 || !(answer.again || answer.status >= 500)) throw Error(`GitHub answered ${answer.status} to ${path.split('?')[0]}`);
		await delay(wait * 2 ** i);
	}
};

const none = { pr: '', own: false, head: '', base: '', nav: false, wait: '', commit: '', web: '', android: '', unplanned: '' };
const isNav = (pull) => (pull.labels ?? []).some((l) => l.name === 'nav');

/**
 * @param run {eventName, event, actor, attempt, sha, repository, commit, number}: GitHub's words, and the inputs
 * @param ask {pull(number), mergeOf(pull, sha), hasPictures(sha), plan(head, base)}: what only GitHub or the files tell
 */
export async function runOf({ eventName, event, actor, attempt, sha, repository, commit, number }, ask) {
	if (eventName === 'pull_request') {
		const pull = event.pull_request;
		const about = { ...none, pr: String(pull.number), own: pull.head.repo?.full_name === repository, head: pull.head.sha, base: pull.base.sha, nav: isNav(pull) };
		// The bot's pictures are not retaken: no commit of its follows another. GitHub makes runs of its own for that
		// commit, and keeps them until a person approves them.
		if (await ask.hasPictures(about.head)) return { ...about, wait: actor === BOT ? STARTED : '' };
		if (about.nav) return about;
		let plan;
		try {
			plan = await ask.plan(about.head, about.base);
		} catch (error) {
			return { ...about, unplanned: error.message };
		}
		const pictures = plan.web.parts.length + plan.android.parts.length > 0;
		return {
			...about,
			web: JSON.stringify(plan.web),
			android: JSON.stringify(plan.android),
			// A fork gets no commit. Who runs the workflow again does not want to wait.
			wait: pictures && about.own && attempt === 1 ? WAITS : ''
		};
	}
	if (commit && commit !== sha) return { ...none, wait: MOVED_ON };
	if (!number) return none;
	const pull = await ask.pull(number);
	if (pull.state !== 'open' || pull.head.repo?.full_name !== repository || pull.head.sha !== sha)
		throw Error(`${sha.slice(0, 7)} is not the newest commit of an open pull request #${number} of this repository`);
	if (pull.mergeable === false) throw Error(`#${number} conflicts with ${pull.base.ref}: resolve that to start the checks`);
	return { ...none, pr: String(pull.number), own: true, head: sha, base: pull.base.sha, nav: isNav(pull), commit: (await ask.mergeOf(pull, sha)) ?? '' };
}

/** GitHub's answers, and the files' of the checkout this runs in. */
export function asked({ repository, token, api = 'https://api.github.com', cwd = process.cwd(), wait = 3000, log = console.log }) {
	const get = askingGitHub({ repository, token, api, wait });
	const run = (command, ...args) => {
		const { status, stdout, stderr, error } = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 26 });
		if (status !== 0) throw Error(`${command} ${args.slice(0, 3).join(' ')}: ${error?.message ?? (stderr.trim().split('\n').at(-1) || `ended with ${status}`)}`);
		return stdout.trim();
	};
	const planOf = (text) => {
		const { shots, pictures, parts } = JSON.parse(text);
		if (!Array.isArray(shots) || !Array.isArray(parts) || !shots.every((s) => /^\w+$/.test(s)) || !parts.every((p) => /^\d+\/\d+$/.test(p))) throw Error(`Not a plan of pictures: ${text.slice(0, 200)}`);
		if (!parts.length) return { shots, pictures, parts };
		console.error(`The whole plan: ${pictures} pictures of ${shots.length} screens in ${parts.length} parts`);
		return { shots: shots.slice(0, 3), pictures: Math.round((pictures / shots.length) * 3), parts: ['1/2', '2/2'] };
	};
	// GitHub works out whether a pull request can be merged after each push: `null` until then.
	const pull = async (number) => {
		for (let i = 0; ; i++) {
			const found = await get(`pulls/${number}`);
			if (found.mergeable !== null || i === 20) return found;
			await delay(wait);
		}
	};
	return {
		pull,
		/** The merge of the pull request's newest commit with its base, as pull requests are tested; undefined where it is the commit itself. */
		async mergeOf(found, sha) {
			const files = async (commit) => (await get(`git/commits/${commit}`)).tree.sha;
			for (let i = 0; i < 20; i++) {
				if (/^[0-9a-f]{40}$/.test(found.merge_commit_sha ?? '')) {
					const merge = await get(`git/commits/${found.merge_commit_sha}`);
					if (merge.parents.length === 2 && merge.parents[1].sha === sha) {
						const same = merge.tree.sha === (await files(sha));
						log(same ? `Tested: ${sha}, which has all of ${found.base.ref}` : `Tested: ${merge.sha}, ${sha} merged with ${found.base.ref} (${merge.parents[0].sha})`);
						return same ? undefined : merge.sha;
					}
				}
				await delay(wait);
				found = await pull(found.number);
			}
			log(`Tested: ${sha}, the branch as it is: GitHub has no merge of it with ${found.base.ref}`);
			return undefined;
		},
		/** Whether the commit is the bot's own with the pictures. */
		hasPictures: (sha) => run('git', 'log', '-1', '--format=%an: %s', sha) === `${BOT}: ${TITLE}`,
		plan(head, base) {
			// The pull request's own commit: GitHub's merge of it, checked out here, is another for every run.
			const here = run('git', 'rev-parse', 'HEAD');
			run('git', 'checkout', '--quiet', '--detach', head);
			try {
				return {
					web: planOf(run('node', 'web/apps/consumer/tools/screenshots/capture-screenshots.ts', '--plan', '--changed', base)),
					android: planOf(run('python3', 'android/tools/screenshots/capture-screenshots.py', '--plan', '--changed', base))
				};
			} finally {
				run('git', 'checkout', '--quiet', '--detach', here);
			}
		}
	};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const env = process.env;
	const found = await runOf(
		{
			eventName: env.GITHUB_EVENT_NAME,
			event: JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')),
			actor: env.GITHUB_ACTOR,
			attempt: Number(env.GITHUB_RUN_ATTEMPT),
			sha: env.GITHUB_SHA,
			repository: env.GITHUB_REPOSITORY,
			commit: env.COMMIT,
			number: env.NUMBER
		},
		asked({ repository: env.GITHUB_REPOSITORY, token: env.GH_TOKEN, api: env.GITHUB_API_URL })
	);
	for (const [name, value] of Object.entries(found)) appendFileSync(env.GITHUB_OUTPUT, `${name}=${String(value).replace(/[\r\n]+/g, ' ')}\n`);
	console.log(JSON.stringify(found, undefined, '\t'));
	if (found.unplanned) console.log(`::warning title=Screenshots::Which pictures to retake could not be told: ${found.unplanned.replace(/[\r\n]+/g, ' ')}`);
}
