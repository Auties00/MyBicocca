// Whether main may be released although a target failed (src/publish/released.ts), in web-app.yml's `accepted` job of a
// run started by hand:
//
//   node src/cli/released.ts --run <id> --verdict <gate.json>
//
// fails unless that run may be released with the targets ACCEPTED names.
import { parseArgs } from 'node:util';
import * as core from '@actions/core';
import { messageOf } from '../errors.ts';
import { acceptance } from '../publish/released.ts';

async function main(argv: string[]) {
	const { values } = parseArgs({ args: argv, options: { run: { type: 'string' }, verdict: { type: 'string' } } });
	if (!values.run || !values.verdict) throw Error('Usage: node src/cli/released.ts --run <id> --verdict <gate.json>');
	const { ok, why } = await acceptance({ run: values.run, named: process.env.ACCEPTED ?? '', verdict: values.verdict });
	if (!ok) throw Error(why);
	core.info(why);
	if (process.env.GITHUB_STEP_SUMMARY) await core.summary.addRaw(`${why}\n`, true).write();
}

if (import.meta.main) main(process.argv.slice(2)).catch((error: unknown) => core.setFailed(messageOf(error)));
