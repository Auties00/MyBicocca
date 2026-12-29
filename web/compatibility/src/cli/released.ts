// Whether main may be released (src/publish/released.ts):
//
//   node src/cli/released.ts
//       web-app.yml's `full-set` job, on a push to main: whether a full set passed its gate for this commit or
//       its tree. Its output `passed` says; when none has, the run says "not released" and does not fail.
//   node src/cli/released.ts --run <id> --verdict <gate.json>
//       web-app.yml's `accepted` job, in a run started by hand to release a finished full set: fails unless that
//       run may be released with the targets ACCEPTED names.
import { parseArgs } from 'node:util';
import * as core from '@actions/core';
import { messageOf } from '../errors.ts';
import { acceptance, released } from '../publish/released.ts';

/** What a push to main says when no full set passed for it. */
export const NOT_RELEASED = 'not released: no full set has passed for this commit';

async function main(argv: string[]) {
	const { values } = parseArgs({ args: argv, options: { run: { type: 'string' }, verdict: { type: 'string' } } });
	if (values.run !== undefined) {
		if (!values.verdict) throw Error('Usage: node src/cli/released.ts --run <id> --verdict <gate.json>');
		const { ok, why } = await acceptance({ run: values.run, named: process.env.ACCEPTED ?? '', verdict: values.verdict });
		if (!ok) throw Error(why);
		core.info(why);
		if (process.env.GITHUB_STEP_SUMMARY) await core.summary.addRaw(`${why}\n`, true).write();
		return;
	}
	const { ok, why } = await released();
	core.setOutput('passed', String(ok));
	if (ok) core.info(why);
	else core.notice(why, { title: NOT_RELEASED });
}

if (import.meta.main) main(process.argv.slice(2)).catch((error: unknown) => core.setFailed(messageOf(error)));
