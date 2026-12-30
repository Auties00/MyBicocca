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
import type { CTRFReport } from 'ctrf';
import { DeviceExtra } from '../contracts/report.ts';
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

/** The words whose notes say a page had them whole only some time after they were typed (devices/ios/device.ts `fill`), with how long. */
export function lateWords(report: CTRFReport): string[] {
	return report.results.tests.flatMap((t) => {
		const notes = (t.extra as { notes?: unknown } | undefined)?.notes;
		if (!Array.isArray(notes)) return [];
		return notes
			.map((n) => (typeof n === 'string' ? /^late word: .* (\d+) ms after it was typed$/.exec(n) : null))
			.filter((m) => m !== null)
			.map((m) => `${t.name} (${m[1]} ms)`);
	});
}

/**
 * The scenarios whose notes say a press was made once more, one per such note: its click reached something else
 * or its place was taken (devices/clicked.ts), or the simulator lost the finger's lift (devices/ios/device.ts), which is said.
 */
export function pressedAgain(report: CTRFReport): string[] {
	return report.results.tests.flatMap((t) => {
		const notes = (t.extra as { notes?: unknown } | undefined)?.notes;
		return Array.isArray(notes) ? notes.filter((n): n is string => typeof n === 'string' && /pressed once more/.test(n)).map((n) => (/lost the finger's lift/.test(n) ? `${t.name} (the simulator lost the finger)` : /then no click, and nothing of the page changed since/.test(n) ? `${t.name} (Safari lost the click)` : t.name)) : [];
	});
}

/** The scenarios whose notes say they ran again because the simulator stood still (suite/context.ts `ranAgainFor`), with how long. */
export function ranAgain(report: CTRFReport): string[] {
	return report.results.tests.flatMap((t) => {
		const notes = (t.extra as { notes?: unknown } | undefined)?.notes;
		if (!Array.isArray(notes)) return [];
		return notes
			.map((n) => (typeof n === 'string' ? /^ran again: the simulator stood still for (\d+) s/.exec(n) : null))
			.filter((m) => m !== null)
			.map((m) => `${t.name} (${m[1]} s, ${t.status})`);
	});
}
