// Shows a pull request's new run on its report page at the run's start (src/publish/start.ts), from
// the `report-start` job of web-app.yml:
//
//   node src/cli/report-start.ts
import * as core from '@actions/core';
import { messageOf } from '../errors.ts';
import { startReport } from '../publish/start.ts';

if (import.meta.main)
	startReport().then(
		({ written, why }) => (written ? core.info(why) : core.notice(`The report page is not written: ${why}`)),
		(error: unknown) => core.setFailed(messageOf(error))
	);
