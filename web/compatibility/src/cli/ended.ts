// Waits, at most 30 s, until a cancelled job's suite has finished its film and report (src/cli/running.ts), before
// the job keeps them; run from web/compatibility: node src/cli/ended.ts <results-folder>
import * as core from '@actions/core';
import { messageOf } from '../errors.ts';
import { suiteEnded } from './running.ts';

async function main([root, ...rest]: string[]) {
	if (!root || rest.length) throw Error('Usage: node src/cli/ended.ts <results-folder>');
	const began = Date.now();
	const ended = await suiteEnded(root);
	const seconds = `${((Date.now() - began) / 1000).toFixed(1)} s`;
	if (ended) core.info(`The suite has ended (waited ${seconds})`);
	else core.warning(`The stopped suite still runs after ${seconds}: its report and film are kept as they are now`, { title: 'The suite did not end' });
}

if (import.meta.main) main(process.argv.slice(2)).catch((error: unknown) => core.setFailed(messageOf(error)));
