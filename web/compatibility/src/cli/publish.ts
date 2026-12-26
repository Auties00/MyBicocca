// Publishes a workflow run's compatibility results (src/publish/run.ts), run from web/compatibility:
//
//   node src/cli/publish.ts <reports-folder> [--download] [--reference] [--jobs <file>] [--post]
//
// <reports-folder> holds the downloaded `report-*` artifacts; with `--download` it is made, and the
// run's artifacts are read into it a few at a time. `--jobs` is the run's jobs as GitHub's
// API lists them; without it, `<reports-folder>/jobs.json` when there, else they are asked of the API
// (GH_TOKEN with `actions: read`). `--reference` publishes main's run: it records the history and
// stores the baselines. `--post` posts the PR comment, updating only the bot's own comment.
import { existsSync, mkdirSync } from 'node:fs';
import { parseArgs } from 'node:util';
import * as core from '@actions/core';
import { messageOf } from '../errors.ts';
import { publish } from '../publish/run.ts';

async function main(argv: string[]) {
	const { values, positionals } = parseArgs({
		args: argv,
		allowPositionals: true,
		options: { download: { type: 'boolean', default: false }, reference: { type: 'boolean', default: false }, jobs: { type: 'string' }, post: { type: 'boolean', default: false } }
	});
	const [root] = positionals;
	if (!root || positionals.length > 1) throw Error('Usage: node src/cli/publish.ts <reports-folder> [--download] [--reference] [--jobs <file>] [--post]');
	if (values.download) mkdirSync(root, { recursive: true });
	if (!existsSync(root)) throw Error(`The reports folder ${root} does not exist`);
	const { jobs, notes, errors } = await publish({ root, download: values.download, reference: values.reference, jobs: values.jobs, post: values.post });
	for (const note of notes) core.notice(note);
	core.info(`Published ${jobs.length} jobs from ${root}`);
	if (errors.length) core.setFailed(errors.join('\n'));
}

if (import.meta.main) main(process.argv.slice(2)).catch((error: unknown) => core.setFailed(messageOf(error)));
