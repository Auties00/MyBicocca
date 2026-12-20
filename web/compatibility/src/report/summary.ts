// What a configuration tells GitHub when it ends, through @actions/core, beyond what
// ctrf-io/github-test-reporter writes from its CTRF report:
// - an annotation per failure, with the configuration in its title (GitHub shows ten per step: past
//   nine, one more counts the rest);
// - a warning per browser restart;
// - one warning naming every popup still answered over the page although setup should have prevented
//   it.
//
// The job summary itself comes from ctrf-io/github-test-reporter (pinned by SHA), in a step after
// the run, with `if: always()` so a failed or interrupted run still gets one:
//   report-path:     web/compatibility/results/**/ctrf.json   (every configuration of the job)
//   title:           Web / ${{ matrix.id }}
//   summary-report:  true      the counts
//   failed-report:   true      each failure with its message
//   skipped-report:  true      what was skipped, and why
//   annotate:        false     annotated here, with the configuration in the title
//   pull-request:    false     the PR comment is src/publish's
//   exit-on-no-files: false    a job lost before its first report says so in the gate, not here
// (`summary: true` is its default: it writes to the job summary.)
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
	const failed = report.results.tests.filter((t) => t.status === 'failed');
	const shown = failed.length > ANNOTATIONS ? ANNOTATIONS - 1 : failed.length;
	for (const t of failed.slice(0, shown)) core.error(shorten(readable(t.message) || 'failed', 1000), { title: shorten(`${where}: ${t.name}`, 250) });
	if (failed.length > shown) core.error(`${failed.length - shown} more scenarios failed: see the job summary.`, { title: where });
	for (const why of d?.died ?? []) core.warning(shorten(why, 1000), { title: `${where}: the browser was restarted` });
	if (d?.unprevented.length)
		core.warning(`Answered over the page although setup should have prevented them: ${d.unprevented.join(', ')}`, {
			title: `${where}: popups not prevented`
		});
}
