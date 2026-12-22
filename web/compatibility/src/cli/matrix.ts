// Writes the compatibility matrix to $GITHUB_OUTPUT: the groups of targets (`groups`, and
// `groups-macos`), each with its own matrix and the slots it may use, and warns of expired quarantine entries and an old StatCounter snapshot.
import { appendFileSync } from 'node:fs';
import { targets } from '../config/matrix.ts';
import { minutesOf, outputs, plan, readDurations } from '../config/plan.ts';
import { expired, quarantine } from '../config/quarantine.ts';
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
	const plans = plan(targets, durations);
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
	appendFileSync(output, outputs(plans));
}

