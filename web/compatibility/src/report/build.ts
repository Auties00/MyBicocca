// A configuration's CTRF report (src/contracts/report.ts), built with npm `ctrf` from the tests the
// reporter saw and what the hooks recorded, and saved atomically to `<results>/ctrf.json`.
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { release } from 'node:os';
import { join, relative } from 'node:path';
import { type Attachment, type CTRFReport, type Test, calculateSummary, generateReportId, generateTestId } from 'ctrf';
import { notRunLine } from '../contracts/outcome.ts';
import { DeviceDied } from '../devices/device.ts';
import type { Context } from '../suite/context.ts';
import { DeviceExtra, ScenarioExtra } from '../contracts/report.ts';
import { internal, type Location } from '../suite/locations.ts';
import type { Entry, Recorder } from './evidence.ts';
import { classify } from './kind.ts';
import { type Ended, outcomeOf } from './outcome.ts';
import { provider } from '../config/runners.ts';
import { REPORT_FILE, browserLabel, posix, targetPlatform, targetSystem } from './names.ts';
import { describeScreen } from '../config/screenWords.ts';
import { messageOf } from '../errors.ts';

/** A test as the events told it, before the hooks' records are joined in. */
export interface Raw extends Ended {
	name: string;
	suite: string[];
	file?: string;
	line?: number;
	column?: number;
	/** node:test's own word: pass, fail, skip, todo, cancelled, hook, suite. */
	rawStatus: string;
	duration: number;
	/** When its result was reported (ms since the epoch). */
	reported: number;
	trace?: string;
	failureType?: string;
	/** The error came from the device layer or a driver (src/report/kind.ts). */
	machinery?: boolean;
	notes: string[];
}

/** The device as far as it is known: the browser may never have started. */
export function deviceExtra(c: Context, recorder: Recorder, ended?: number) {
	const t = c.target;
	const info = c.device?.info;
	return {
		target: t.id,
		builds: c.site.versions,
		platform: info?.platform ?? targetPlatform(t),
		device: info?.device ?? (t.kind === 'ios' || t.kind === 'android' ? t.device : provider.systemName(t.runner)),
		browser: info?.browser ?? t.browser,
		browserVersion: info?.browserVersion ?? (t.kind === 'old' ? String(t.old) : t.kind === 'android' ? (t.browserVersion ?? '') : ''),
		...(info?.basedOn ? { basedOn: info.basedOn } : {}),
		system: info?.system ?? targetSystem(t),
		screen: info?.screen ?? describeScreen(c.screen),
		started: recorder.started,
		...(ended !== undefined ? { ended } : {}),
		died: [...recorder.died],
		unprevented: [...c.unprevented],
		...(recorder.film ? { film: recorder.film } : {}),
		...(c.cascade?.ended
			? { cascade: { said: c.cascade.said, first: c.cascade.first, ended: c.cascade.ended, count: c.cascade.count } }
			: {})
	} satisfies DeviceExtra;
}

/** Pairs each test with the item of the same name, in order of their names. */
export function match<T extends { name: string }, U>(raws: T[], items: Map<string, U[]> | U[], name?: (u: U) => string) {
	const queues = new Map<string, U[]>();
	if (items instanceof Map) for (const [key, list] of items) queues.set(key, [...list]);
	else for (const item of items) queues.set(name!(item), [...(queues.get(name!(item)) ?? []), item]);
	return raws.map((raw) => queues.get(raw.name)?.shift());
}

/** Each scenario registered, by name, as often as it has no test of its own. */
function* withoutResult(registered: ReadonlyMap<string, readonly unknown[]>, tests: readonly { name: string }[]) {
	const had = Map.groupBy(tests, (one) => one.name);
	for (const [name, places] of registered) for (let i = had.get(name)?.length ?? 0; i < places.length; i++) yield name;
}

export function buildReport(
	c: Context,
	recorder: Recorder,
	raws: Raw[],
	options: { ended?: number; locations?: Map<string, Location[]>; errors?: string[] } = {}
): CTRFReport {
	const registered = options.locations ?? new Map<string, Location[]>();
	const device: DeviceExtra = {
		...deviceExtra(c, recorder, options.ended),
		...(options.ended !== undefined ? { lost: [...withoutResult(registered, raws)] } : {})
	};
	const browser = browserLabel(device.browser, device.browserVersion);
	const entries = match<Raw, Entry>(raws, recorder.entries, (e) => e.name);
	const places = match<Raw, Location>(raws, registered);
	const tests: Test[] = raws.map((raw, i) => {
		const entry = entries[i];
		const place = places[i] ?? (raw.file && !internal(raw.file) ? { file: raw.file, line: raw.line } : undefined);
		const died = !!entry?.died || raw.error instanceof DeviceDied;
		const told = c.tells?.get(raw.name);
		const facts = { died, timedOut: raw.failureType === 'testTimeoutFailure', cancelled: raw.rawStatus === 'cancelled' };
		const extra = ScenarioExtra.parse({
			...(entry?.filmAt !== undefined ? { filmAt: entry.filmAt } : {}),
			...(entry?.film ? { film: entry.film } : {}),
			...(entry?.screenshot ? { screenshot: entry.screenshot } : {}),
			notes: [...raw.notes, ...(entry?.notes ?? [])],
			...(c.left?.has(raw.name) ? { left: true } : {}),
			...(raw.status === 'failed' ? { kind: classify(raw.message ?? '', { ...facts, machinery: raw.machinery }) } : {}),
			outcome: outcomeOf(raw, { ...facts, told }),
			events: told?.events ?? []
		});
		const attachments: Attachment[] = [];
		if (entry?.screenshot) attachments.push({ name: 'screenshot', contentType: 'image/png', path: entry.screenshot });
		if (entry?.trace) attachments.push({ name: 'trace', contentType: 'application/json', path: entry.trace });
		if (entry?.source) attachments.push({ name: 'source', contentType: 'text/html', path: entry.source });
		if (entry?.film) attachments.push({ name: 'film', contentType: 'video/mp4', path: entry.film });
		const stop = entry?.ended ?? raw.reported;
		const start = entry?.started ?? Math.round(stop - raw.duration);
		const filePath = place ? posix(relative(process.cwd(), place.file)) : undefined;
		return {
			testId: generateTestId({ name: raw.name, suite: raw.suite, filePath }),
			name: raw.name,
			status: raw.status,
			rawStatus: raw.rawStatus,
			duration: Math.round(raw.duration),
			start,
			stop: Math.max(start, stop),
			...(raw.suite.length ? { suite: raw.suite } : {}),
			...(raw.message ? { message: raw.message } : {}),
			...(raw.trace ? { trace: raw.trace } : {}),
			...(filePath ? { filePath } : {}),
			...(place?.line ? { line: place.line } : {}),
			...(browser ? { browser } : {}),
			device: device.device,
			...(attachments.length ? { attachments } : {}),
			extra: extra as Record<string, unknown>
		};
	});
	const parsed = DeviceExtra.safeParse(device);
	const errors = (options.errors ?? []).map((message) => ({ message }));
	if (!parsed.success) errors.push({ message: `The device's details are not valid: ${parsed.error.message}` });
	if (c.stopped) errors.push({ message: c.stopped.says });
	// First of all: what ended the rest of the run, so that its "Not run" failures are read as one.
	const spent = device.cascade;
	if (spent) errors.unshift({ message: notRunLine({ why: 'cascade', ...spent }) });
	const env = process.env;
	const repository = env.GITHUB_REPOSITORY;
	const server = env.GITHUB_SERVER_URL ?? 'https://github.com';
	const stop = options.ended ?? Math.max(recorder.started, ...tests.map((t) => t.stop ?? 0));
	return {
		reportFormat: 'CTRF',
		specVersion: '0.3.0',
		reportId: generateReportId(),
		timestamp: new Date(stop).toISOString(),
		generatedBy: 'mybicocca-compatibility',
		results: {
			tool: { name: 'node:test', version: process.version },
			summary: calculateSummary(tests, { start: recorder.started, stop }),
			tests,
			...(errors.length ? { errors } : {}),
			environment: {
				reportName: [c.target.id, device.screen].filter(Boolean).join(' · '),
				testEnvironment: c.target.id,
				osPlatform: process.platform,
				osRelease: release(),
				...(env.GITHUB_SHA ? { commit: env.GITHUB_SHA } : {}),
				...(env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME ? { branchName: env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME } : {}),
				...(env.GITHUB_RUN_ID ? { buildId: env.GITHUB_RUN_ID } : {}),
				...(env.GITHUB_RUN_NUMBER ? { buildNumber: Number(env.GITHUB_RUN_NUMBER) } : {}),
				...(repository && env.GITHUB_RUN_ID
					? {
							repositoryName: repository,
							repositoryUrl: `${server}/${repository}`,
							buildUrl: `${server}/${repository}/actions/runs/${env.GITHUB_RUN_ID}`
						}
					: {}),
				extra: (parsed.success ? parsed.data : device) as Record<string, unknown>
			}
		}
	};
}

const file = (c: Context) => join(c.results, REPORT_FILE);
let saves = 0;
/** By report file: the number of the save whose report is in place. */
const placed = new Map<string, number>();

/** A temporary file of its own for each save, so two saves never write into the same one. */
const temporary = (c: Context, number: number) => `${file(c)}.${process.pid}.${number}.tmp`;

/**
 * Puts a written report in place, unless one begun later is there already: a save still writing when a
 * stopped job's last report was made would replace it, and the report would not say it was interrupted.
 */
function place(c: Context, tmp: string, number: number) {
	const path = file(c);
	if (number < (placed.get(path) ?? 0)) return rmSync(tmp, { force: true });
	renameSync(tmp, path);
	placed.set(path, number);
}

export async function save(c: Context, report: CTRFReport) {
	const number = ++saves;
	const tmp = temporary(c, number);
	await mkdir(c.results, { recursive: true });
	await writeFile(tmp, JSON.stringify(report, null, '\t'));
	place(c, tmp, number);
}

/** For the moments nothing may wait: a signal, the configuration's first report. */
export function saveSync(c: Context, report: CTRFReport) {
	const number = ++saves;
	const tmp = temporary(c, number);
	mkdirSync(c.results, { recursive: true });
	writeFileSync(tmp, JSON.stringify(report, null, '\t'));
	place(c, tmp, number);
}

/** The report of a configuration that started and has no result yet; never throws. */
export function saveInitial(c: Context, recorder: Recorder) {
	try {
		saveSync(c, buildReport(c, recorder, []));
	} catch (error) {
		process.stderr.write(`The first CTRF report was not written: ${messageOf(error)}\n`);
	}
}
