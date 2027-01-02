// How a screen configuration ended, by the report it left (contracts/job.ts).
import { existsSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import type { ScreenOutcome } from '../contracts/job.ts';
import { DeviceExtra, ScenarioExtra } from '../contracts/report.ts';
import { waves } from './told.ts';

const Report = z.object({
	results: z.object({
		tests: z.array(z.object({ name: z.string(), status: z.string(), extra: ScenarioExtra.optional() })),
		environment: z.object({ extra: DeviceExtra.pick({ ended: true, lost: true }) })
	})
});

const read = (file: string) => Report.parse(JSON.parse(readFileSync(file, 'utf8'))).results;

export function screenOutcome(file: string): ScreenOutcome {
	const stopped = (why: Extract<ScreenOutcome, { state: 'stopped' }>['why'], counts = { ran: 0, skipped: 0, failed: 0 }) => ({ state: 'stopped', why, ...counts }) as const;
	if (!existsSync(file)) return stopped('no-report');
	let report: ReturnType<typeof read>;
	let before: typeof report.tests;
	try {
		report = read(file);
		before = waves(dirname(file)).flatMap((wave) => read(wave).tests);
	} catch {
		return stopped('unreadable');
	}
	const { environment } = report;
	// Every job starts its browser: that one counts once.
	const here = new Set(report.tests.map((t) => t.name));
	const tests = [...before.filter((t) => !here.has(t.name)), ...report.tests];
	const count = (is: (test: (typeof tests)[number]) => boolean) => tests.filter(is).length;
	const failed = count((t) => t.status === 'failed');
	const skipped = count((t) => t.status === 'skipped');
	const ran = count((t) => t.status !== 'other' && t.status !== 'skipped' && t.extra?.outcome?.state !== 'not-run');
	if (tests.some((t) => t.status === 'other')) return stopped('interrupted', { ran, skipped, failed });
	if (environment.extra.ended === undefined) return stopped('not-ended', { ran, skipped, failed });
	const lost = environment.extra.lost ?? [];
	const left = count((t) => t.extra?.left === true);
	return failed || lost.length || !ran ? { state: 'failed', ran, skipped, failed, left, lost } : { state: 'passed', ran, skipped };
}
