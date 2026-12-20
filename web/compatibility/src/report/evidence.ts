// What the report takes from the device while scenarios run: the film and its chapters, popups still
// answered, and on failure a screenshot and the page's trace. `install(context)` sets the suite's
// `hooks` (suite/context.ts) and writes a first `ctrf.json` (the configuration started, nothing ran
// yet); the reporter reads what was recorded when it writes the report.
//
// Files, relative to the configuration's results folder:
//   film.mp4, film-2.mp4, ...   the configuration's film (desktop, iOS), with chapters embedded; a new
//                               part starts when the browser was restarted (or the device replaced),
//                               and the scenarios after it point at their part (`film`, `filmAt`)
//   film.vtt, film-2.vtt, ...   each part's chapters as WebVTT, one per scenario, from its start
//   films/<nn>-<name>.mp4       one film per scenario (Android, Appium's recorder)
//   evidence/<nn>-<name>.png    the screen when a scenario failed (`screenshot('screen')`)
//   evidence/<nn>-<name>.json   the page's trace: its address, the errors, requests and service
//                               worker messages the site saw since the scenario's reset
//   evidence/<nn>-<name>.html   the page's source (`source()` of the page API, capped by the page)
// The hooks never throw: gathering evidence must not fail or stop a scenario. Each failure is kept as
// a note of the scenario instead.
//
// Where a scenario is written: node:test places each test where `test()` is called, which is inside
// `scenario()` in suite/context.ts. `scenario()` should therefore call
// `remember(name, callerLocation())` when it defines a test; the report then gives the scenario's own
// file and line (`filePath`, `line`), and leaves them out rather than pointing at suite/context.ts.
import { execFile } from 'node:child_process';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import * as core from '@actions/core';
import { type Context, hooks } from '../suite/context.ts';
import type { CallOptions, Device } from '../devices/device.ts';
import { saveInitial } from './build.ts';
import { slug } from './names.ts';

const run = promisify(execFile);

/** How long one piece of evidence may take before it is given up on. */
export const EVIDENCE_TIMEOUT = 30_000;

/** One run of a scenario as the hooks saw it. */
export interface Entry {
	name: string;
	/** Its number in the run, from 1; names the evidence files. */
	index: number;
	started: number;
	ended?: number;
	/** Milliseconds into its film. */
	filmAt?: number;
	/** Its film when not the configuration's first: its own (Android), or a later part. */
	film?: string;
	/** Which part of the configuration's film it is in. */
	part?: number;
	screenshot?: string;
	trace?: string;
	/** The page's HTML when it failed. */
	source?: string;
	notes: string[];
	error?: string;
	/** Whether the browser died or was restarted after it. */
	died?: boolean;
}

/** A part of the configuration's film. */
interface Part {
	file: string;
	device: Device;
	started: number;
	stopped?: boolean;
}

export interface RecorderOptions {
	now?: () => number;
	/** Whether to write GitHub's log groups around each scenario. */
	groups?: boolean;
	/** Whether to embed the chapters into the film with ffmpeg once it has stopped. */
	chapters?: boolean;
}

/** Races a promise against a timer, so a device that hangs cannot hold the suite. */
async function within<T>(start: () => Promise<T>, ms: number, what: string): Promise<T> {
	let timer: NodeJS.Timeout | undefined;
	try {
		return await Promise.race([
			// Called inside: a method that throws before returning a promise is caught too.
			Promise.resolve().then(start),
			new Promise<never>((_, reject) => {
				timer = setTimeout(() => reject(Error(`${what} took longer than ${ms / 1000} s`)), ms);
			})
		]);
	} finally {
		clearTimeout(timer);
	}
}

const reason = (error: unknown) =>
	(error instanceof Error ? error.message : String(error)).split('\n')[0].slice(0, 300);

/** The messages of an error and of its causes, as the reporter and the death list keep them. */
export function errorText(error: unknown): string {
	const parts: string[] = [];
	for (let e: unknown = error, depth = 0; e != null && depth < 4; depth++) {
		if (e instanceof Error) {
			if (e.message && !parts.includes(e.message)) parts.push(e.message);
			e = e.cause;
		} else {
			if (!parts.includes(String(e))) parts.push(String(e));
			break;
		}
	}
	return parts.join('\n');
}

export interface Location {
	file: string;
	line: number;
	column?: number;
}

const locations = new Map<string, Location[]>();

/** Records where a scenario is written, for its report entry (see the top of this file). */
export function remember(name: string, location: Location | undefined) {
	if (location) locations.set(name, [...(locations.get(name) ?? []), location]);
}

/** The locations remembered, by scenario name, in the order the scenarios were defined. */
export const remembered = () => new Map([...locations].map(([name, list]) => [name, [...list]]));

/** The first frame of a stack outside suite/context.ts and this module: where `scenario()` was called. */
export function callerLocation(stack = new Error().stack ?? ''): Location | undefined {
	for (const line of stack.split('\n').slice(1)) {
		const match = line.match(/\(?((?:file:\/\/)?[^\s()]+?):(\d+):(\d+)\)?\s*$/);
		if (!match) continue;
		const file = match[1].startsWith('file://') ? fileURLToPath(match[1]) : match[1];
		if (/[\\/]suite[\\/]context\.ts$|[\\/]report[\\/]evidence\.ts$/.test(file) || file.startsWith('node:')) continue;
		return { file, line: Number(match[2]), column: Number(match[3]) };
	}
	return undefined;
}

export class Recorder {
	readonly entries: Entry[] = [];
	/** Why the browser died or was restarted, each time. */
	readonly died: string[] = [];
	readonly started: number;
	readonly context: Context;
	private readonly parts: Part[] = [];
	private restarts: number;
	/** Deaths declared by their error whose restart has not been seen yet. */
	private declared = 0;
	private grouped = false;
	private closing?: Promise<void>;
	private readonly now: () => number;
	private readonly options: RecorderOptions;

	constructor(context: Context, options: RecorderOptions = {}) {
		this.context = context;
		this.options = options;
		this.now = options.now ?? Date.now;
		this.started = this.now();
		this.restarts = context.restartsLeft;
	}

	/** The configuration's film: its first part, once it started. */
	get film() {
		return this.parts[0]?.file;
	}

	/** The latest run of a scenario by this name. */
	entry(name: string) {
		for (let i = this.entries.length - 1; i >= 0; i--) if (this.entries[i].name === name) return this.entries[i];
		return undefined;
	}

	/**
	 * Restarts used since the last look, each recorded and charged to the last failed scenario: the
	 * suite restarts a browser after a scenario failed with it (a death, or a timeout). Returns how
	 * many there were.
	 */
	private countRestarts() {
		const used = this.restarts - this.context.restartsLeft;
		if (used <= 0) return 0;
		this.restarts = this.context.restartsLeft;
		for (let i = 0; i < used; i++) {
			// A death the error declared is already on the list: its restart is not another one.
			if (this.declared > 0) {
				this.declared--;
				continue;
			}
			const failed = [...this.entries].reverse().find((e) => e.error !== undefined && !e.died);
			const last = this.entries.at(-1);
			if (failed) {
				failed.died = true;
				this.died.push(`${failed.name}: ${failed.error!.split('\n')[0]}`);
			} else this.died.push(last ? `${last.name}: the browser was restarted again` : 'The browser was restarted before any scenario');
		}
		return used;
	}

	/** Records a death the error itself declares (DeviceDied), before or without a restart. */
	declareDeath(name: string, error: string) {
		const entry = this.entry(name);
		if (entry?.died) return;
		if (entry) {
			entry.died = true;
			this.declared++;
		}
		this.died.push(`${name}: ${error.split('\n')[0]}`);
	}

	async start(name: string, c: Context) {
		const restarted = this.countRestarts();
		if (this.grouped) core.endGroup();
		this.grouped = false;
		if (this.options.groups) {
			core.startGroup(name);
			this.grouped = true;
		}
		const entry: Entry = { name, index: this.entries.length + 1, started: this.now(), notes: [] };
		this.entries.push(entry);
		const device = c.device;
		if (device?.film) {
			if (device.info.platform === 'android') {
				const file = `films/${String(entry.index).padStart(3, '0')}-${slug(name)}.mp4`;
				try {
					await mkdir(join(c.results, 'films'), { recursive: true });
					await within(() => device.film!.start(join(c.results, file)), EVIDENCE_TIMEOUT, 'Starting the film');
					entry.film = file;
					entry.filmAt = 0;
				} catch (error) {
					entry.notes.push(`No film: ${reason(error)}`);
				}
			} else {
				const part = this.parts.at(-1);
				if (!part || restarted || part.device !== device) {
					// A restarted browser (or a new device) films anew: the old film may have died with it.
					if (part && !part.stopped) await this.stop(part);
					const file = this.parts.length ? `film-${this.parts.length + 1}.mp4` : 'film.mp4';
					try {
						await mkdir(c.results, { recursive: true });
						await within(() => device.film!.start(join(c.results, file)), EVIDENCE_TIMEOUT, 'Starting the film');
						this.parts.push({ file, device, started: this.now() });
					} catch (error) {
						entry.notes.push(`No film: ${reason(error)}`);
					}
				}
			}
		}
		// The chapter starts where the scenario does, once the film is rolling.
		entry.started = this.now();
		const part = this.parts.at(-1);
		if (entry.film === undefined && part && !part.stopped) {
			entry.part = this.parts.length - 1;
			entry.filmAt = Math.max(0, entry.started - part.started);
			if (entry.part > 0) entry.film = part.file;
		}
		await this.answer(c, entry, 'before');
	}

	async failed(name: string, error: unknown, c: Context) {
		const entry = this.entry(name);
		const text = errorText(error) || 'failed';
		if (entry) entry.error = text;
		if (error instanceof Error && error.name === 'DeviceDied') this.declareDeath(name, text);
		const device = c.active ?? c.device;
		if (!device || !entry) return;
		const base = `evidence/${String(entry.index).padStart(3, '0')}-${slug(name)}`;
		await mkdir(join(c.results, 'evidence'), { recursive: true }).catch(() => {});
		try {
			const png = await within(() => device.screenshot('screen'), EVIDENCE_TIMEOUT, 'The screenshot');
			await writeFile(join(c.results, base + '.png'), png);
			entry.screenshot = base + '.png';
		} catch (e) {
			entry.notes.push(`No screenshot: ${reason(e)}`);
		}
		try {
			const url = await within(() => device.call('url', [], { timeout: 10_000 }), EVIDENCE_TIMEOUT, 'The address').catch(
				(e: unknown) => `unknown (${reason(e)})`
			);
			const site = c.site;
			const trace = {
				scenario: name,
				at: new Date(this.now()).toISOString(),
				url,
				errors: [...site.errors],
				requests: site.requests.slice(-300),
				worker: [...site.worker],
				answers: site.answers,
				network: site.network,
				fixture: site.fixture
			};
			await writeFile(join(c.results, base + '.json'), JSON.stringify(trace, null, '\t'));
			entry.trace = base + '.json';
		} catch (e) {
			entry.notes.push(`No trace: ${reason(e)}`);
		}
		try {
			// The page API's `source()` (the document's HTML, capped by the page). Called by name until
			// PageApi lists it, so this compiles before and after.
			const source = device.call as unknown as (name: 'source', args: [], options?: CallOptions) => Promise<string>;
			const html = await within(() => source('source', [], { timeout: 10_000 }), EVIDENCE_TIMEOUT, 'The page source');
			await writeFile(join(c.results, base + '.html'), String(html));
			entry.source = base + '.html';
		} catch (e) {
			entry.notes.push(`No page source: ${reason(e)}`);
		}
	}

	async finished(name: string, c: Context) {
		const entry = this.entry(name);
		if (entry) {
			await this.answer(c, entry, 'after');
			const device = c.device;
			if (entry.film && entry.part === undefined && device?.film)
				await within(() => device.film!.stop(), EVIDENCE_TIMEOUT, 'Stopping the film').catch((e: unknown) =>
					entry.notes.push(`The film may be incomplete: ${reason(e)}`)
				);
			entry.ended = this.now();
		}
		if (this.grouped) {
			core.endGroup();
			this.grouped = false;
		}
	}

	/** Popups still over the page: declined, named in the scenario's notes and in the run's warning. */
	private async answer(c: Context, entry: Entry, when: 'before' | 'after') {
		const device = c.active ?? c.device;
		if (!device?.popups) return;
		try {
			const names = await within(() => device.popups!.answer(), EVIDENCE_TIMEOUT, 'Answering popups');
			for (const name of names) {
				c.unprevented.add(name);
				entry.notes.push(`Popup answered ${when} the scenario: ${name}`);
			}
		} catch (e) {
			entry.notes.push(`Popups could not be checked ${when} the scenario: ${reason(e)}`);
		}
	}

	private async stop(part: Part) {
		part.stopped = true;
		await within(() => part.device.film!.stop(), EVIDENCE_TIMEOUT * 2, 'Stopping the film').catch((e: unknown) => {
			process.stderr.write(`The film ${part.file} may be incomplete: ${reason(e)}\n`);
		});
	}

	/**
	 * At the end of the configuration: the last restarts counted, the film stopped and its chapters
	 * written. Safe to call more than once; never throws.
	 */
	finish(): Promise<void> {
		this.closing ??= this.close().catch((e: unknown) => {
			process.stderr.write(`The film's chapters were not written: ${reason(e)}\n`);
		});
		return this.closing;
	}

	private async close() {
		this.countRestarts();
		if (this.grouped) {
			core.endGroup();
			this.grouped = false;
		}
		const ended = this.now();
		for (const [i, part] of this.parts.entries()) {
			if (!part.stopped) await this.stop(part);
			const chapters = this.chapters(i, ended);
			if (!chapters.length) continue;
			const vtt = part.file.replace(/\.mp4$/, '.vtt');
			await writeFile(join(this.context.results, vtt), webvtt(chapters)).catch(() => {});
			if (this.options.chapters !== false) await embed(this.context.results, part.file, chapters).catch(() => {});
		}
	}

	/** A film part's chapters: each scenario from its start, until the next one starts. */
	chapters(part = 0, ended = this.now()): Chapter[] {
		const p = this.parts[part];
		if (!p) return [];
		const next = this.parts[part + 1];
		const end = (next ? next.started : ended) - p.started;
		const marks = this.entries.filter((e) => e.part === part && e.filmAt !== undefined);
		return marks.map((e, i) => ({
			title: e.name,
			start: e.filmAt!,
			end: Math.max(e.filmAt! + 1, i + 1 < marks.length ? marks[i + 1].filmAt! : end)
		}));
	}
}

export interface Chapter {
	title: string;
	start: number;
	end: number;
}

const stamp = (ms: number) => {
	const h = Math.floor(ms / 3_600_000);
	const m = Math.floor((ms % 3_600_000) / 60_000);
	const s = Math.floor((ms % 60_000) / 1000);
	const pad = (n: number, w = 2) => String(n).padStart(w, '0');
	return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(Math.floor(ms % 1000), 3)}`;
};

export function webvtt(chapters: Chapter[]) {
	return (
		'WEBVTT\n\n' +
		chapters.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.title.replace(/\n/g, ' ')}\n`).join('\n')
	);
}

/** FFMETADATA chapters, which ffmpeg copies into the film without encoding it again. */
export function ffmetadata(chapters: Chapter[]) {
	const escape = (text: string) => text.replace(/[=;#\\\n]/g, (c) => '\\' + c);
	return (
		';FFMETADATA1\n' +
		chapters.map((c) => `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${c.start}\nEND=${c.end}\ntitle=${escape(c.title)}\n`).join('')
	);
}

async function embed(results: string, file: string, chapters: Chapter[]) {
	// A CommonJS module whose export is the path: Node hands it over as `default`.
	const ffmpeg = (await import('ffmpeg-static')).default as unknown as string | null;
	if (!ffmpeg) return;
	const film = join(results, file);
	const meta = film.replace(/\.mp4$/, '.ffmeta');
	const out = film.replace(/\.mp4$/, '.chapters.mp4');
	await writeFile(meta, ffmetadata(chapters));
	try {
		await run(
			ffmpeg,
			['-y', '-v', 'error', '-i', film, '-i', meta, '-map', '0', '-map_metadata', '1', '-map_chapters', '1', '-codec', 'copy', out],
			{ timeout: 180_000 }
		);
		await rename(out, film);
	} finally {
		await rm(meta, { force: true });
		await rm(out, { force: true });
	}
}

let active: Recorder | undefined;

/** The recorder `install` set up for this context, or a fresh one (no hooks ran). */
export function recorderFor(c: Context) {
	if (active?.context !== c) active = new Recorder(c);
	return active;
}

/** Runs a hook so that nothing it does can throw into the scenario. */
const total =
	<A extends unknown[]>(hook: (...args: A) => Promise<void>, what: string) =>
	async (...args: A) => {
		try {
			await hook(...args);
		} catch (error) {
			process.stderr.write(`The report's ${what} hook failed: ${reason(error)}\n`);
		}
	};

/**
 * Sets the suite's hooks to record this configuration's evidence, and writes the first CTRF report:
 * the configuration started, no scenario has a result yet.
 */
export function install(c: Context, options: RecorderOptions = {}) {
	active = new Recorder(c, { groups: process.env.GITHUB_ACTIONS === 'true', ...options });
	const recorder = active;
	hooks.start = total((name: string, context: Context) => recorder.start(name, context), 'start');
	hooks.failed = total((name: string, error: unknown, context: Context) => recorder.failed(name, error, context), 'failed');
	hooks.finished = total((name: string, context: Context) => recorder.finished(name, context), 'finished');
	saveInitial(c, recorder);
	return recorder;
}

/** Stops the film and writes its chapters; for the child to call before it closes the device. */
export function finish() {
	return active?.finish() ?? Promise.resolve();
}
