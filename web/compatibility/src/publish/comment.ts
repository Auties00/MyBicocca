// The job summary of a compatibility run: what the report page says first, in a few lines, and the
// link to the page. The pull request's comment is one line, the link alone (src/publish/github.ts,
// linkComment); a fork's run, which publishes nothing, has only this summary.
import type { Report } from './page/model.ts';

const clean = (text: string) => text.replace(/[<>[\]`*_|\\]/g, ' ').replace(/\s+/g, ' ').trim();

/** Markdown for the job summary: the verdict, the counts and the first problems; everything from test output made plain. */
export function summaryText(report: Report, url?: string, maxProblems = 10) {
	const d = report.totals.devices;
	const failed = d.failed + d.broken;
	const verdict =
		report.state === 'running' ? 'still running' : failed ? `${failed} of ${report.devices.length} devices failed` : d['not run'] || d.cancelled ? `${d['not run'] + d.cancelled} devices did not run` : 'all passed';
	const exempt = report.totals.exempt;
	const open = report.problems.filter((p) => p.state !== 'known');
	return [
		`### Compatibility: ${verdict}`,
		'',
		`${d.passed} devices passed · ${failed} failed · ${d['not run'] + d.cancelled + d.running} not run · ${exempt ? `${exempt} not counted (report only or quarantined) · ` : ''}${report.totals.checks.passed.toLocaleString('en')} checks passed`,
		...(open.length ? ['', ...open.slice(0, maxProblems).map((p) => `- ${clean(p.title)} (${p.devices} device${p.devices === 1 ? '' : 's'})`)] : []),
		...(open.length > maxProblems || report.moreProblems ? [`- and ${open.length - Math.min(open.length, maxProblems) + report.moreProblems} more`] : []),
		...(url ? ['', `[The report page](${url})`] : [])
	].join('\n');
}
