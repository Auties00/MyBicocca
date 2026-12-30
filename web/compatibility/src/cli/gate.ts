// The compatibility gate (src/publish/gate.ts), run from web/compatibility:
//
//   node src/cli/gate.ts [<jobs.json>] [--visual <visual.json>] [--verdict <gate.json>]
//
// <jobs.json> is the run's jobs as GitHub's API lists them; without it they are asked of the API
// (GH_TOKEN with `actions: read`, GITHUB_RUN_ID). `--visual` is the report job's visual.json, which a
// pull request's run needs. `--verdict` is where the gate's verdict is written, which a release of a full
// set with its failures named reads (src/publish/released.ts).
import { parseArgs } from 'node:util';
import * as core from '@actions/core';
import { messageOf } from '../errors.ts';
import { gate } from '../publish/gate.ts';

async function main(argv: string[]) {
	const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { visual: { type: 'string' }, verdict: { type: 'string' } } });
	if (positionals.length > 1) throw Error('Usage: node src/cli/gate.ts [<jobs.json>] [--visual <visual.json>] [--verdict <gate.json>]');
	await gate({ jobs: positionals[0], visual: values.visual, verdict: values.verdict });
}

if (import.meta.main) main(process.argv.slice(2)).catch((error: unknown) => core.setFailed(messageOf(error)));
