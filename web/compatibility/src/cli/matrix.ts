// Writes the compatibility matrix to $GITHUB_OUTPUT: every target in its group, each group with its own matrix and
// how many of it may run at once, those that start first apart (`first`, `first-macos`; then
// `groups`, `groups-macos`; config/plan.ts), less those an earlier run passed with the very same files, which `earlier`
// names (publish/earlier.ts; the report and the gate are given it as MYBICOCCA_EARLIER). Where those cannot be looked
// up, every target runs. Also warns of expired quarantine entries and an old StatCounter snapshot.
//
// Environment: GITHUB_OUTPUT; GH_TOKEN (`actions: read`), GITHUB_REPOSITORY, GITHUB_SHA and GITHUB_RUN_ID to look for
// earlier runs; MYBICOCCA_TESTED, the commit the run tests where it is not GITHUB_SHA; and MYBICOCCA_KNOWN, whether a target with a known red counts as passed (a pull request's run).
import { appendFileSync } from 'node:fs';
import { countsKnown, hasKnown } from '../config/known.ts';
import { targets } from '../config/matrix.ts';
import { minutesOf, outputs, plan, readDurations } from '../config/plan.ts';
import { expired, quarantine } from '../config/quarantine.ts';
import { snapshotAge } from '../config/support.ts';
import { messageOf } from '../errors.ts';
import { type Earlier, earlierRuns, untested } from '../publish/earlier.ts';
import { gitHub } from '../publish/github.ts';

async function lookedUp(): Promise<Earlier[]> {
	const { MYBICOCCA_TESTED, GITHUB_SHA, GITHUB_RUN_ID: run } = process.env;
	const sha = MYBICOCCA_TESTED || GITHUB_SHA;
	const gh = gitHub(process.env);
	if (!gh || !sha || !run) return [];
	const known = countsKnown(process.env);
	try {
		const earlier = await earlierRuns(gh, { targets, sha, run, known });
		for (const e of earlier) console.log(`::notice title=Tested before::${Object.keys(e.targets).length} jobs of run ${e.run} stand for this run’s: it tested the same files of the web app`);
		// Said only where it is what makes main test a tested commit again.
		const again = known || !earlier.length ? [] : targets.filter((t) => hasKnown(t));
		if (again.length) console.log(`::notice title=Tested again::${again.map((t) => t.id).join(', ')}: a pull request passes their known reds (config/known.ts), a release does not`);
		return earlier;
	} catch (error) {
		console.log(`::warning title=Tested before::Earlier runs could not be looked up, so every target runs: ${messageOf(error).slice(0, 300)}`);
		return [];
	}
}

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
	const earlier = await lookedUp();
	const own = untested(targets, earlier);
	for (const p of plan(own, durations)) {
		const hours = p.targets.reduce((sum, t) => sum + minutesOf(t, durations), 0) / 60;
		console.log(
			`${p.group}: ${p.targets.length} jobs, ${p.maxParallel} at once, about ${hours.toFixed(0)} job-hours`
		);
	}
	appendFileSync(output, `${outputs(own, durations)}earlier=${earlier.length ? JSON.stringify(earlier) : ''}\n`);
}
