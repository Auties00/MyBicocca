// What a configuration tells GitHub when it ends, through @actions/core, beyond what
// ctrf-io/github-test-reporter writes from its CTRF report:
// - an annotation per failure, with the configuration in its title (GitHub shows ten per step: past
//   nine, one more counts the rest);
// - a warning per browser restart;
// - one warning naming every popup still answered over the page although setup should have prevented
//   it;
// - first of all, the failure of the browser's side that ended the rest of the run, if one did.
//
// The job summary comes from ctrf-io/github-test-reporter (.github/actions/compatibility-results),
// with `annotate: false` because annotations are written here, with the configuration in the title.
import * as core from '@actions/core';
import type { CTRFReport } from 'ctrf';
import { DeviceExtra } from './contract.ts';
import { readable, shorten } from './names.ts';

/** GitHub shows at most this many error annotations of one step. */
export const ANNOTATIONS = 10;

/** Writes the annotations and the warnings. Only meant for GitHub Actions. */
export function github(report: CTRFReport) {
	const d = DeviceExtra.safeParse(report.results.environment?.extra).data;
	const where = d ? [d.target, d.screen].filter(Boolean).join(' · ') : (report.results.environment?.reportName ?? '');
	if (d?.cascade)
		core.error(
			shorten(`${d.cascade.count} scenarios in a row, from "${d.cascade.first}" to "${d.cascade.ended}", failed on the same failure of the browser's side, the last after a restart for it; every scenario after them failed "Not run": ${d.cascade.said}`, 1000),
			{ title: shorten(`${where}: the rest not run`, 250) }
		);
	const failed = report.results.tests.filter((t) => t.status === 'failed');
	// One annotation is the cascade's; the rest share what GitHub shows.
	const room = d?.cascade ? ANNOTATIONS - 1 : ANNOTATIONS;
	const shown = failed.length > room ? room - 1 : failed.length;
	for (const t of failed.slice(0, shown)) core.error(shorten(readable(t.message) || 'failed', 1000), { title: shorten(`${where}: ${t.name}`, 250) });
	if (failed.length > shown) core.error(`${failed.length - shown} more scenarios failed: see the job summary.`, { title: where });
	for (const why of d?.died ?? []) core.warning(shorten(why, 1000), { title: `${where}: the browser was restarted` });
	if (d?.unprevented.length)
		core.warning(`Answered over the page although setup should have prevented them: ${d.unprevented.join(', ')}`, {
			title: `${where}: popups not prevented`
		});
}
