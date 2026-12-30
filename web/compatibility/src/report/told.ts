// What a target's jobs told before they lost their device or their time ran out. A check that gave a verdict there, passed or failed, keeps
// it and is not run again; the next wave (src/cli/waves.ts) runs only those left. Each earlier wave's results stay in
// a folder of their own beside this one's, as a second report of the same device.
import { existsSync, globSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type CTRFReport, calculateSummary } from 'ctrf';
import { REPORT_FILE } from './names.ts';
import { passed } from './passed.ts';

const read = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as CTRFReport;
/** The reports earlier waves left of this configuration. */
export const waves = (results: string) => globSync(`wave-*/${REPORT_FILE}`, { cwd: results }).map((file) => join(results, file));

/** Takes the results an earlier wave left in `from` into this one's, without the checks it left to run. */
export function takeTold(from: string, results: string) {
	const before = globSync('wave-*', { cwd: from });
	if (!before.length && !existsSync(join(from, REPORT_FILE))) return;
	mkdirSync(results, { recursive: true });
	for (const wave of before) renameSync(join(from, wave), join(results, wave));
	// None where that wave's machine never got ready.
	if (!existsSync(join(from, REPORT_FILE))) return;
	const report = read(join(from, REPORT_FILE));
	const { results: told } = report;
	told.tests = told.tests.filter((t) => !t.extra?.left);
	if (!told.tests.length) return;
	const wave = before.length + 1;
	const into = join(results, `wave-${wave}`);
	renameSync(from, into);
	told.summary = calculateSummary(told.tests, { start: told.summary.start, stop: told.summary.stop });
	delete told.errors;
	const device = told.environment?.extra;
	if (device) device.screen = [device.screen, `wave ${wave}`].filter(Boolean).join(', ');
	writeFileSync(join(into, REPORT_FILE), JSON.stringify(report, null, '\t'));
}

/** The checks earlier waves gave a verdict on. */
export const told = (results: string) => new Set(waves(results).flatMap((file) => read(file).results.tests.map((t) => t.name)));

/** Whether nothing failed that an earlier wave told. */
export const toldPassed = (results: string) => waves(results).every(passed);

/** The checks this report leaves to the next wave, and why; nothing when the browser's start, the first of them, is left too: that machine never got ready. */
export function leftOver(results: string): string | undefined {
	const file = join(results, REPORT_FILE);
	if (!existsSync(file)) return undefined;
	const { tests, errors } = read(file).results;
	const left = tests.filter((t) => t.extra?.left);
	return left.length && !tests[0].extra?.left ? `${left.length} of ${tests.length} checks are left. ${errors?.[0]?.message ?? left[0].message}` : undefined;
}
