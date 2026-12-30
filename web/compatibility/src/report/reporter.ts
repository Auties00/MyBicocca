// The suite's node:test reporter: one CTRF report per screen configuration, written with npm `ctrf`
// to `<results>/ctrf.json` (src/contracts/report.ts, src/report/build.ts). It runs in the
// configuration's own process, next to the tests (isolation none), so it reads the context and what
// `install`'s hooks recorded.
//
// - Each test becomes a CTRF test with its suites, duration, start and place; skips keep their reason
//   as the message, `todo` tests are `pending`.
// - Failures keep their message and stack, and a kind (src/report/kind.ts). Nothing that failed is
//   lost or counted twice:
//   - a scenario that ran when the job was stopped is `interrupted`, whichever way it ended after that: the
//     browser is being closed. One that had failed before the stop is failed, also when its own result never comes;
//   - a suite whose body throws, or whose hook fails, is itself a failed entry;
//   - tests cancelled with their parent (`cancelledByParent`) are failed, never passed;
//   - a parent that failed only because a subtest did is not counted again, and a parent whose
//     subtests ran is not a check of its own when it passes.
// - `t.diagnostic` notes, and the hooks' own notes (popups answered, evidence that failed), become
//   the scenario's `notes`; the film position, the film part and the screenshot come from the hooks.
// - The report is never far behind the run: `install` writes the first one before any scenario, each
//   result rewrites it (at most every `interval`, with a trailing write for the last results), a
//   SIGTERM or SIGINT writes it at once, stops the film, writes it again and then ends the process
//   (unless other listeners are there to do so), and a failed write is reported on stderr without
//   stopping the run. Only the last write has `ended`.
// - At the end: failure annotations and one warning naming the popups still answered
//   (src/report/summary.ts), and a line of totals. The job summary comes from
//   ctrf-io/github-test-reporter, which reads these reports.
//
// Use: `install(context)`, then `run({ files, isolation: 'none' }).compose(reporter(context))`.
import { join } from 'node:path';
import type { TestEvent } from 'node:test/reporters';
import { validate } from 'ctrf';
import { type Context, context as currentContext } from '../suite/context.ts';
import { type Raw, buildReport, save, saveSync } from './build.ts';
import { remembered } from '../suite/locations.ts';
import { INTERRUPTED } from '../contracts/report.ts';
import { type Entry, type Recorder, errorText, recorderFor } from './evidence.ts';
import { fromMachinery } from './kind.ts';
import { REPORT_FILE } from './names.ts';
import { github } from './summary.ts';
import { messageOf } from '../errors.ts';


export interface ReporterOptions {
	now?: () => number;
	/** Least time between two writes while the run goes. */
	interval?: number;
	/** Whether to write GitHub's annotations; by default when running in Actions. */
	github?: boolean;
	/** Whether a SIGTERM or SIGINT saves the report before the process ends (default true). */
	signals?: boolean;
}

type Details = { duration_ms?: number; type?: 'suite' | 'test'; error?: unknown };

/** What a failure event says: its message and stack, from the error the test threw. */
function failure(error: unknown) {
	const failed = error as { cause?: unknown; failureType?: string; message?: string } | undefined;
	const cause = failed?.cause;
	const own = failed?.failureType === 'testCodeFailure' || failed?.failureType === 'hookFailed';
	const source = cause instanceof Error || (own && cause !== undefined) ? cause : error;
	const message = errorText(source) || failed?.message || 'failed';
	return {
		message: message.slice(0, 8000),
		trace: source instanceof Error && source.stack ? source.stack.slice(0, 16000) : undefined,
		error: source,
		errorName: source instanceof Error ? source.name : undefined,
		failureType: failed?.failureType,
		machinery: fromMachinery(source)
	};
}

const seconds = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

function line(raw: Raw) {
	if (raw.status === 'passed') return `ok ${raw.name} (${seconds(raw.duration)})\n`;
	if (raw.status === 'failed') return `FAILED ${raw.name} (${seconds(raw.duration)}): ${(raw.message ?? '').split('\n')[0]}\n`;
	return `${raw.rawStatus} ${raw.name}${raw.message ? ': ' + raw.message : ''}\n`;
}

/** The scenario as the job's stop left it: neither passed nor failed; what it said, if it did, is kept. */
const interruptedBy = (signal: NodeJS.Signals, raw: Raw): Raw => ({
	...raw,
	status: 'other',
	rawStatus: INTERRUPTED,
	message: [`Interrupted: the job was stopped (${signal}) before this scenario ended`, raw.message].filter(Boolean).join('\n')
});

/**
 * The reporter for one configuration. `get` gives its context (by default the suite's), read only
 * once the run has events, so the reporter can be made before `begin`.
 */
export function reporter(get: Context | (() => Context) = currentContext, options: ReporterOptions = {}) {
	const now = options.now ?? Date.now;
	const interval = options.interval ?? 5000;
	return async function* ctrfReporter(source: AsyncIterable<TestEvent>): AsyncGenerator<string> {
		const raws: Raw[] = [];
		const stack: string[] = [];
		/** By nesting: whether a test at that depth has had subtests reported since it started. */
		const parents: boolean[] = [];
		let last: { raw: Raw; nesting: number; file?: string; line?: number; column?: number } | undefined;
		let c: Context | undefined;
		let recorder: Recorder | undefined;
		let written = 0;
		let trailing: NodeJS.Timeout | undefined;
		let failedWrite = false;
		let interrupted: string | undefined;
		/** The scenario that had not ended when the job was stopped, until its own result comes, if it ever does. */
		let atStop: Raw | undefined;
		const ready = () => {
			c ??= typeof get === 'function' ? get() : get;
			recorder ??= recorderFor(c);
			return { c, recorder };
		};
		const build = (ended?: number) => {
			const r = ready();
			return buildReport(r.c, r.recorder, atStop ? [...raws, atStop] : raws, {
				ended,
				locations: remembered(),
				...(interrupted ? { errors: [`The run was interrupted (${interrupted}) before it ended`] } : {})
			});
		};
		const write = async () => {
			clearTimeout(trailing);
			trailing = undefined;
			written = now();
			try {
				await save(ready().c, build());
			} catch (error) {
				if (!failedWrite) process.stderr.write(`The CTRF report could not be written: ${messageOf(error)}\n`);
				failedWrite = true;
			}
		};
		/** A scenario without a result yet, as the report has it meanwhile: failed if it already had, else interrupted. */
		const unfinished = ({ name, started, error, thrown, machinery }: Entry, signal: NodeJS.Signals): Raw => {
			const raw: Raw = {
				name,
				suite: stack.slice(0, Math.max(0, stack.lastIndexOf(name))),
				status: 'failed',
				rawStatus: 'fail',
				duration: now() - started,
				reported: now(),
				...(error === undefined ? {} : { message: error }),
				error: thrown,
				errorName: thrown instanceof Error ? thrown.name : undefined,
				machinery,
				notes: []
			};
			return error === undefined ? interruptedBy(signal, raw) : raw;
		};
		const onSignal = async (signal: NodeJS.Signals) => {
			// GitHub sends a second signal some seconds after the first: the stop is the first one's.
			const { recorder: rec } = ready();
			if (!rec.stopped) {
				rec.stop(signal);
				atStop = rec.atStop && unfinished(rec.atStop, signal);
			}
			interrupted = signal;
			clearTimeout(trailing);
			const saveNow = () => {
				try {
					saveSync(ready().c, build());
				} catch (error) {
					process.stderr.write(`The CTRF report could not be written: ${messageOf(error)}\n`);
				}
			};
			// At once, in case the process goes before the film is done; then again with the film.
			saveNow();
			await Promise.race([ready().recorder.finish(), new Promise((r) => setTimeout(r, 20_000).unref())]);
			saveNow();
			// Other listeners (the child's own cleanup) decide when the process ends; alone, this does.
			if (process.listenerCount(signal) === 0) process.exit(signal === 'SIGINT' ? 130 : 143);
		};
		const listener = (signal: NodeJS.Signals) => void onSignal(signal);
		if (options.signals !== false) {
			process.once('SIGTERM', listener);
			process.once('SIGINT', listener);
		}
		const record = (raw: Raw, nesting: number, place: { file?: string; line?: number; column?: number }) => {
			if (raw.name === atStop?.name) atStop = undefined;
			raws.push(raw);
			last = { raw, nesting, ...place };
		};
		try {
			for await (const event of source) {
				// Of node:test's many events, the ones a report is made of.
				// eslint-disable-next-line @typescript-eslint/switch-exhaustiveness-check
				switch (event.type) {
					case 'test:start':
						stack[event.data.nesting] = event.data.name;
						stack.length = event.data.nesting + 1;
						parents[event.data.nesting] = false;
						if (event.data.nesting > 0) parents[event.data.nesting - 1] = true;
						break;
					case 'test:pass':
					case 'test:fail': {
						const data = event.data;
						const details = data.details as Details;
						const hadSubtests = parents[data.nesting] === true;
						parents[data.nesting] = false;
						const { recorder: rec } = ready();
						let raw: Raw = {
							name: data.name,
							suite: stack.slice(0, data.nesting),
							file: data.file,
							line: data.line,
							column: data.column,
							status: 'passed',
							rawStatus: 'pass',
							duration: details.duration_ms ?? 0,
							reported: now(),
							notes: []
						};
						const place = { file: data.file, line: data.line, column: data.column };
						if (event.type === 'test:pass') {
							// Suites, and parents whose subtests were the checks, are not checks themselves.
							if (details.type === 'suite' || hadSubtests) {
								last = undefined;
								break;
							}
							if (data.skip !== undefined) {
								raw.status = 'skipped';
								raw.rawStatus = 'skip';
								if (typeof data.skip === 'string') raw.message = data.skip;
							} else if (data.todo !== undefined) {
								raw.status = 'pending';
								raw.rawStatus = 'todo';
								if (typeof data.todo === 'string') raw.message = data.todo;
							} else if (rec.stopped && rec.cutShort(raw.name)) raw = interruptedBy(rec.stopped, raw);
						} else {
							const f = failure(details.error);
							// Its subtests' failures are already counted.
							if (f.failureType === 'subtestsFailed') {
								last = undefined;
								break;
							}
							if (data.todo !== undefined) {
								Object.assign(raw, { status: 'pending', rawStatus: 'todo', said: f.message, error: f.error, errorName: f.errorName, machinery: f.machinery });
								raw.message = typeof data.todo === 'string' ? `${data.todo} (failed: ${f.message.split('\n')[0]})` : f.message;
								record(raw, data.nesting, place);
								yield line(raw);
								break;
							}
							const cancelled = f.failureType === 'cancelledByParent';
							Object.assign(raw, {
								status: 'failed',
								rawStatus: cancelled ? 'cancelled' : f.failureType === 'hookFailed' ? 'hook' : details.type === 'suite' ? 'suite' : 'fail',
								message: cancelled
									? `Cancelled: it did not finish before ${raw.suite.length ? `“${raw.suite.at(-1)}”` : 'its parent'} ended`
									: f.failureType === 'hookFailed'
										? `A hook failed: ${f.message}`
										: f.message,
								trace: f.trace,
								error: f.error,
								errorName: f.errorName,
								failureType: f.failureType,
								machinery: f.machinery
							});
							if (rec.stopped && rec.cutShort(raw.name)) raw = interruptedBy(rec.stopped, raw);
							else if (f.errorName === 'DeviceDied') rec.declareDeath(raw.name, f.message);
						}
						record(raw, data.nesting, place);
						yield line(raw);
						if (now() - written >= interval) await write();
						else trailing ??= setTimeout(() => void write(), Math.max(0, interval - (now() - written))).unref();
						break;
					}
					case 'test:diagnostic': {
						// A test's notes follow its result, with its place; the run's totals have none.
						const d = event.data;
						if (last && d.file !== undefined && d.nesting === last.nesting && d.file === last.file && d.line === last.line && d.column === last.column)
							last.raw.notes.push(d.message);
						break;
					}
					case 'test:stdout':
					case 'test:stderr':
						yield event.data.message;
						break;
					default:
						break;
				}
			}
		} finally {
			clearTimeout(trailing);
			process.off('SIGTERM', listener);
			process.off('SIGINT', listener);
		}
		const { c: ctx, recorder: rec } = ready();
		await rec.finish();
		const report = build(now());
		const valid = validate(report);
		if (!valid.valid) yield `The CTRF report does not follow the schema: ${valid.errors.map((e) => e.message).join('; ')}\n`;
		try {
			await save(ctx, report);
		} catch (error) {
			yield `The CTRF report could not be written: ${messageOf(error)}\n`;
		}
		if (options.github ?? process.env.GITHUB_ACTIONS === 'true') github(report);
		const s = report.results.summary;
		yield `${s.passed} passed, ${s.failed} failed, ${s.skipped} skipped${s.pending ? `, ${s.pending} todo` : ''} · ${join(ctx.results, REPORT_FILE)}\n`;
	};
}
