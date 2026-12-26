// Leaves in a target's results folder what the report needs (src/report/trim.ts), before the job
// uploads it; run from web/compatibility: node src/cli/trim.ts <results-folder>
import { existsSync } from 'node:fs';
import * as core from '@actions/core';
import { messageOf } from '../errors.ts';
import { trim } from '../report/trim.ts';

async function main([root, ...rest]: string[]) {
	if (!root || rest.length) throw Error('Usage: node src/cli/trim.ts <results-folder>');
	if (!existsSync(root)) return core.info(`No results in ${root}`);
	const { films, bytes, left, profiles } = await trim(root);
	core.info(`${films} films of failed scenarios kept (${Math.round(bytes / 1_000_000)} MB)${left ? `, ${left} beyond the limit left out` : ''}`);
	if (profiles) core.info(`${profiles} browser profiles deleted`);
}

if (import.meta.main) main(process.argv.slice(2)).catch((error: unknown) => core.setFailed(messageOf(error)));
