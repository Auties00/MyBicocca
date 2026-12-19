import { readFileSync } from 'node:fs';
import { type Job, quarantine, targets } from './matrix.ts';

// Whether the compatibility run passes: every target's job succeeded, except those quarantined for a
// known problem outside the app. Usage: node gate.ts <jobs.json> (the run's jobs: name, conclusion).
const jobs: Job[] = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const result = (id: string) =>
	jobs.find((job) => job.name === 'Web / ' + id)?.conclusion ?? 'missing';
const failed = [];
for (const target of targets) {
	const outcome = result(target.id);
	if (outcome === 'success') continue;
	const held = quarantine[target.id];
	if (held)
		console.log(
			`::warning title=Quarantined::${target.id} ${outcome}: ${held.reason} (${held.issue})`
		);
	else failed.push(`${target.id} ${outcome}`);
}
if (failed.length) {
	console.log(
		`::error title=Compatibility::${failed.length} targets did not pass: ${failed.join(', ')}`
	);
	process.exit(1);
}
console.log('Every target passed, or is quarantined.');
