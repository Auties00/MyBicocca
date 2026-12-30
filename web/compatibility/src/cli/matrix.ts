// Writes the compatibility matrix to $GITHUB_OUTPUT: the targets MYBICOCCA_SELECTION asks for
// (config/selection.ts; all when it is not set) in their groups (`groups`, and
// `groups-macos`), each with its own matrix and the slots it may use, and the day the small set was chosen on
// (`day`, which the report and the gate are given as MYBICOCCA_SMALL_DAY); and warns of expired quarantine
// entries and an old StatCounter snapshot.
import { appendFileSync } from 'node:fs';
import { targets } from '../config/matrix.ts';
import { minutesOf, outputs, plan, readDurations } from '../config/plan.ts';
import { expired, quarantine } from '../config/quarantine.ts';
import { dayOf, leftOut, outOfDate, select, selectionOf } from '../config/selection.ts';
import { snapshotAge } from '../config/support.ts';

if (import.meta.main) {
	const output = process.env.GITHUB_OUTPUT;
	if (!output) {
		console.error(
			'GITHUB_OUTPUT is not set: run this in a GitHub Actions step, or set it to a file.'
		);
		process.exit(1);
	}
	// The run goes ahead: the gate fails on an expired entry once the results are in.
	for (const [id, entry] of Object.entries(quarantine))
		if (expired(entry))
			console.log(
				`::warning title=Quarantine::${id} expired on ${entry.expires}: renew or remove it (${entry.issue})`
			);
	const age = snapshotAge();
	if (age > 45)
		console.log(
			`::warning title=Support::The StatCounter snapshot (src/config/statcounter.json) is ${age} days old`
		);
	const durations = readDurations();
	const selection = selectionOf(process.env);
	const day = dayOf(process.env);
	const { targets: own, left, total } = select(targets, selection, day);
	if (left.length) console.log(`::notice title=Selection::${leftOut(selection, own, left, total)}`);
	// A device whose two weeks in the small set are over left it by itself: said, so the list is kept up.
	if (selection === 'small')
		for (const j of outOfDate(day))
			console.log(`::notice title=Small set::${j.id} left the small set after ${j.until} (${j.fault}): remove it from JOINED in config/selection.ts, or renew it with a newer full set's fault`);
	const plans = plan(own, durations);
	for (const p of plans) {
		if (!p.targets.length) {
			console.error(`The group ${p.group} is empty, and GitHub refuses an empty matrix`);
			process.exit(1);
		}
		const hours = p.targets.reduce((sum, t) => sum + minutesOf(t, durations), 0) / 60;
		console.log(
			`${p.group}: ${p.targets.length} jobs, ${p.maxParallel} at once, about ${hours.toFixed(0)} job-hours`
		);
	}
	appendFileSync(output, outputs(plans) + `day=${day}\n`);
}

