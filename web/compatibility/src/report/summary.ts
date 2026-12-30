// What a configuration tells GitHub when it ends, through @actions/core, beyond what
// ctrf-io/github-test-reporter writes from its CTRF report:
// - an annotation per failure, with the configuration in its title (GitHub shows ten per step: past
//   nine, one more counts the rest);
// - a warning per browser restart;
// - one warning counting the words a page had whole only some time after they were typed (iOS, `fill`);
// - one warning naming every popup still answered over the page although setup should have prevented
//   it;
// - one warning counting the presses made once more, naming their scenarios (whose notes say why), and
//   which of them the simulator had lost;
// - one warning naming the scenarios run once more because the iOS simulator stood still (suite/context.ts
//   `ranAgainFor`);
// - first of all, the failure of the browser's side that ended the rest of the run, if one did.
//
// The job summary comes from ctrf-io/github-test-reporter (.github/actions/compatibility-results),
// with `annotate: false` because annotations are written here, with the configuration in the title.
import * as core from '@actions/core';
import type { CTRFReport, Test } from 'ctrf';
import type { ScenarioEvent } from '../contracts/outcome.ts';
import { DeviceExtra, ScenarioExtra } from '../contracts/report.ts';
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
	const late = lateWords(report);
	if (late.length)
		core.warning(shorten(`${late.length} word${late.length === 1 ? '' : 's'} came late to the page they were typed in: ${late.join('; ')}`, 1000), {
			title: `${where}: words that came late`
		});
	const again = pressedAgain(report);
	if (again.length)
		core.warning(shorten(`${again.length} press${again.length === 1 ? '' : 'es'} made once more, for the reason in each scenario's notes: ${again.join('; ')}`, 1000), {
			title: `${where}: presses made once more`
		});
	const still = ranAgain(report);
	if (still.length)
		core.warning(shorten(`${still.length} scenario${still.length === 1 ? '' : 's'} ran again, the simulator having stood still: ${still.join('; ')}`, 1000), {
			title: `${where}: ran again, the simulator stood still`
		});
	if (d?.unprevented.length)
		core.warning(`Answered over the page although setup should have prevented them: ${d.unprevented.join(', ')}`, {
			title: `${where}: popups not prevented`
		});
}

/** Each event of this kind with the test it came in. */
function events<K extends ScenarioEvent['event']>(report: CTRFReport, kind: K): { test: Test; event: Extract<ScenarioEvent, { event: K }> }[] {
	return report.results.tests.flatMap((test) =>
		(ScenarioExtra.safeParse(test.extra ?? {}).data?.events ?? [])
			.filter((event): event is Extract<ScenarioEvent, { event: K }> => event.event === kind)
			.map((event) => ({ test, event }))
	);
}

/** The words a page had whole only some time after they were typed, with how long. */
export const lateWords = (report: CTRFReport): string[] => events(report, 'late-word').map(({ test, event }) => `${test.name} (${event.ms} ms)`);

const LOST = { moved: '', menu: '', 'lost-finger': ' (the simulator lost the finger)', 'lost-click': ' (Safari lost the click)' };

/** The scenarios in which a press was made once more, one for each press. */
export const pressedAgain = (report: CTRFReport): string[] => events(report, 'pressed-again').map(({ test, event }) => test.name + LOST[event.why]);

/** The scenarios that ran again because the simulator stood still, with how long and how they ended. */
export const ranAgain = (report: CTRFReport): string[] => events(report, 'ran-again').map(({ test, event }) => `${test.name} (${event.stillFor} s, ${test.status})`);
