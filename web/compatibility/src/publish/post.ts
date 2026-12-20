// Posts the PR comment: updates the bot's own newest comment with the marker, or creates one. Only a
// comment written by `github-actions[bot]` is ever edited, so the poster and the gate (which reads
// the same comment, src/publish/github.ts) always agree on which comment holds the ticks.
//
//   node src/publish/post.ts <comment.md>
//
// publish (src/publish/cli.ts) calls this itself with `--post`, right after its last look at the
// ticks; the command is for posting a comment.md written earlier. The pull request comes from
// GITHUB_EVENT_PATH; the token (GH_TOKEN) needs `pull-requests: write`.
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as core from '@actions/core';
import { type GitHub, MARKER, PullRequestEvent, findSticky, gitHub, prNumber } from './github.ts';

/** GitHub refuses longer comments. */
export const MAX_BODY = 65_536;

export async function postComment(gh: GitHub, pr: number, body: string) {
	if (!body.includes(MARKER)) throw Error('The comment has no marker: the gate could not find it');
	if (body.length > MAX_BODY) throw Error(`The comment is ${body.length} characters: GitHub takes ${MAX_BODY}`);
	const existing = await findSticky(gh, pr, MARKER);
	const answer = existing
		? await gh.post(`/repos/${gh.repository}/issues/comments/${existing.id}`, { body }, 'PATCH')
		: await gh.post(`/repos/${gh.repository}/issues/${pr}/comments`, { body });
	if (answer.status !== 200 && answer.status !== 201) throw Error(`GitHub refused the comment (${answer.status}): ${answer.text.slice(0, 300)}`);
	return { updated: !!existing, id: existing?.id };
}

export async function main(args: string[], env: NodeJS.ProcessEnv = process.env, fetcher?: typeof fetch) {
	const [file] = args;
	if (!file || !existsSync(file)) throw Error('Usage: node src/publish/post.ts <comment.md>');
	const event = env.GITHUB_EVENT_PATH && existsSync(env.GITHUB_EVENT_PATH) ? PullRequestEvent.parse(JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))) : {};
	const pr = prNumber(event, env.GITHUB_EVENT_NAME);
	if (pr === undefined) throw Error('Not a pull request: there is nowhere to post');
	const gh = gitHub(env, fetcher);
	if (!gh) throw Error('No GitHub token (GH_TOKEN, with pull-requests: write)');
	const result = await postComment(gh, pr, readFileSync(file, 'utf8'));
	core.info(result.updated ? `Updated the comment ${result.id}` : 'Posted the comment');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main(process.argv.slice(2)).catch((error: unknown) => core.setFailed((error as Error).message));
}
