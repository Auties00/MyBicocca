// Re-runs the compatibility gate when a page is ticked in the bot's comment (src/publish/approve.ts),
// from the `issue_comment: [edited]` workflow:
//
//   node src/cli/approve.ts
import * as core from '@actions/core';
import { messageOf } from '../errors.ts';
import { approve } from '../publish/approve.ts';

if (import.meta.main)
	approve().then(
		({ why }) => core.info(why),
		(error: unknown) => core.setFailed(messageOf(error))
	);
