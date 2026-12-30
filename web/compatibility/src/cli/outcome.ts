// Says how a target's job ended, by the reports of its configurations, whatever ended it; run from web/compatibility
// before the results are trimmed: node src/cli/outcome.ts <target-id> <results-folder>
// Environment: GITHUB_RUN_ID and GITHUB_RUN_ATTEMPT, the run it is of.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as core from '@actions/core';
import { z } from 'zod';
import { whole } from '../config/parts.ts';
import { JobOutcome, OUTCOME_FILE, stateOf } from '../contracts/job.ts';
import { readEnv } from '../core/env.ts';
import { messageOf } from '../core/errors.ts';
import { REPORT_FILE } from '../report/names.ts';
import { screenOutcome } from '../report/screenOutcome.ts';
import { configurations, findTarget, resultsFor } from './common.ts';

const Run = z.object({ GITHUB_RUN_ID: z.string().optional(), GITHUB_RUN_ATTEMPT: z.coerce.number().int().default(1) });

function main([id, root, ...rest]: string[]) {
	if (!id || !root || rest.length) throw Error('Usage: node src/cli/outcome.ts <target-id> <results-folder>');
	const target = findTarget(id);
	const { GITHUB_RUN_ID: run, GITHUB_RUN_ATTEMPT: attempt } = readEnv(Run);
	const outcome = JobOutcome.parse({
		version: 1,
		job: { target: whole(target), part: target.part },
		of: run === undefined ? undefined : { run, attempt },
		screens: Array.from({ length: configurations(target) }, (_, i) => screenOutcome(join(resultsFor(root, target, i), REPORT_FILE)))
	});
	mkdirSync(root, { recursive: true });
	writeFileSync(join(root, OUTCOME_FILE), JSON.stringify(outcome, null, '\t') + '\n');
	core.info(`${id}: ${stateOf(outcome)} ${JSON.stringify(outcome.screens)}`);
}

if (import.meta.main) {
	try {
		main(process.argv.slice(2));
	} catch (error) {
		core.setFailed(messageOf(error));
	}
}
