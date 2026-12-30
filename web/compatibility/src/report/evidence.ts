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
//   evidence/<nn>-<name>.png    the screen when a scenario failed (`screenshot('screen')`; a desktop's page)
//   evidence/<nn>-<name>.json   the page's trace: its address, the errors, requests and service
//                               worker messages the site saw since the scenario's reset
//   evidence/<nn>-<name>.html   the page's source (`source()` of the page API, capped by the page)
// The hooks never throw: gathering evidence must not fail or stop a scenario. Each failure is kept as
// a note of the scenario instead.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as core from '@actions/core';
import { type Context, hooks } from '../suite/context.ts';
import type { Device } from '../devices/device.ts';
import { saveInitial } from './build.ts';
import { firstLine } from '../errors.ts';
import { type Chapter, embed, webvtt } from './chapters.ts';
import { within } from '../time.ts';
import { fromMachinery } from './kind.ts';
import { slug } from './names.ts';

/** How long one piece of evidence may take before it is given up on. */
export const EVIDENCE_TIMEOUT = 30_000;
/** How long all of a failure's evidence may take: a little less than the suite waits for this hook (suite/context.ts). */
const EVIDENCE_ALL = 170_000;

/**
 * How long stopping a film may take: a minute, and a second for every ten it ran, as off GitHub's runners it is
 * made small then (ffmpeg.ts `recordingStays`; a 2-hour film was given up after 60 s, its encoder killed and the film left broken beside its
 * 2.1 GB raw recording: CI run 51478606835, ios-15.5-tablet-2).
 */
export function filmStopLimit(ranMs: number) {
	return EVIDENCE_TIMEOUT * 2 + Math.max(0, ranMs) / 10;
}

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
	/** What was thrown. */
	thrown?: unknown;
	/** The error came from the device layer or a driver (src/report/kind.ts). */
	machinery?: boolean;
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
	/** The signal that stopped the job, once one did. */
	stopped?: NodeJS.Signals;
	/** The scenario that had not ended when the job was stopped: with an `error` it had failed by then, its evidence still being taken. */
	atStop?: Entry;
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

	/** The job is being stopped: the browser goes, and what a scenario says from here on says nothing about the app. */
	stop(signal: NodeJS.Signals) {
		if (this.stopped) return;
		this.stopped = signal;
		const last = this.entries.at(-1);
		if (last && last.ended === undefined) this.atStop = last;
	}

	/** Whether a result that comes now is of a scenario the stop cut short, not of one that had ended or failed before it. */
	cutShort(name: string) {
		const entry = this.entry(name);
		return !!this.stopped && (!entry || (entry === this.atStop && entry.error === undefined));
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
		// Nothing is filmed or kept of what begins on a browser that is being closed.
		if (this.stopped) return;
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
					entry.notes.push(`No film: ${firstLine(error)}`);
				}
			} else {
				const part = this.parts.at(-1);
				if (!part || restarted || part.device !== device) {
					// A restarted browser (or a new device) films anew: the old film may have died with it.
					if (part && !part.stopped) await this.stopFilm(part);
					const file = this.parts.length ? `film-${this.parts.length + 1}.mp4` : 'film.mp4';
					try {
						await mkdir(c.results, { recursive: true });
						await within(() => device.film!.start(join(c.results, file)), EVIDENCE_TIMEOUT, 'Starting the film');
						this.parts.push({ file, device, started: this.now() });
					} catch (error) {
						entry.notes.push(`No film: ${firstLine(error)}`);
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
		if (this.stopped) return;
		const entry = this.entry(name);
		const text = errorText(error) || 'failed';
		if (entry) Object.assign(entry, { error: text, thrown: error, machinery: fromMachinery(error) });
		if (error instanceof Error && error.name === 'DeviceDied') this.declareDeath(name, text);
		const device = c.active ?? c.device;
		if (device && entry) {
			// Through a lease of its own: what a step given up on still waits for would go on asking for the page
			// beside the next scenario. An installed app's page that was gone, asked for each second while Settings
			// was in front, held the driver for ten minutes (iPadOS 27.2, CI run 52878852159).
			const lease = device.lease();
			const late = setTimeout(() => lease.abandon(), EVIDENCE_ALL);
			try {
				await this.#evidence(name, entry, lease, c);
			} finally {
				clearTimeout(late);
				lease.abandon();
			}
		}
		// After the evidence, which must show the failure: a simulator's logs can take minutes. Asked of
		// the device itself, as the scenario's lease may have been abandoned.
		await c.device?.collectCrashes?.(join(c.results, 'crashes', name.replace(/[^\w.-]+/g, '_'))).catch(() => {});
	}

	/** The failure's screenshot, trace and page source. */
	async #evidence(name: string, entry: Entry, device: Device, c: Context) {
		const base = `evidence/${String(entry.index).padStart(3, '0')}-${slug(name)}`;
		await mkdir(join(c.results, 'evidence'), { recursive: true }).catch(() => {});
		try {
			// A phone's screen is the device's own. A desktop's "screen" is a grab of the real screen where
			// the window stands, with whatever covers it, the PC's owner's own programs too: there the
			// page's picture is kept instead.
			const phone = c.target.kind === 'android' || c.target.kind === 'ios';
			const png = await within(() => device.screenshot(phone ? 'screen' : 'viewport'), EVIDENCE_TIMEOUT, 'The screenshot');
			await writeFile(join(c.results, base + '.png'), png);
			entry.screenshot = base + '.png';
		} catch (e) {
			entry.notes.push(`No screenshot: ${firstLine(e)}`);
		}
		try {
			const url = await within(() => device.call('url', [], { timeout: 10_000 }), EVIDENCE_TIMEOUT, 'The address').catch(
				(e: unknown) => `unknown (${firstLine(e)})`
			);
			const site = c.site;
			// The system's side (Android): what was in front when it failed, and what moved it.
			const system = device.systemState
				? await within(() => device.systemState!(), EVIDENCE_TIMEOUT, 'The system state').catch((e: unknown) => `unknown (${firstLine(e)})`)
				: undefined;
			// The page's own notes: its trace, and the last presses, scrolls and focus changes it saw. They
			// tell a press that never reached the page from one the app did nothing with.
			const page = await within(() => device.call('trace', [], { timeout: 10_000 }), EVIDENCE_TIMEOUT, "The page's notes").catch(
				(e: unknown) => `unknown (${firstLine(e)})`
			);
			const trace = {
				scenario: name,
				at: new Date(this.now()).toISOString(),
				url,
				errors: [...site.errors],
				requests: site.requests.slice(-300),
				worker: [...site.worker],
				answers: site.answers,
				network: site.network,
				fixture: site.fixture,
				page,
				...(system ? { system } : {})
			};
			if (system && typeof system === 'object' && system.resumed !== system.browser)
				entry.notes.push(`In front when it failed: ${system.resumed ?? 'nothing read'}, not the browser (${system.browser})`);
			await writeFile(join(c.results, base + '.json'), JSON.stringify(trace, null, '\t'));
			entry.trace = base + '.json';
		} catch (e) {
			entry.notes.push(`No trace: ${firstLine(e)}`);
		}
		try {
			// The page API's `source()`: the document's HTML, capped by the page.
			const html = await within(
				() => device.call('source', [], { timeout: 10_000 }),
				EVIDENCE_TIMEOUT,
				'The page source'
			);
			await writeFile(join(c.results, base + '.html'), String(html));
			entry.source = base + '.html';
		} catch (e) {
			entry.notes.push(`No page source: ${firstLine(e)}`);
		}
	}

	async finished(name: string, c: Context) {
		const entry = this.entry(name);
		if (entry) {
			if (!this.stopped) await this.answer(c, entry, 'after');
			const device = c.device;
			if (entry.film && entry.part === undefined && device?.film)
				await within(() => device.film!.stop(), EVIDENCE_TIMEOUT, 'Stopping the film').catch((e: unknown) =>
					entry.notes.push(`The film may be incomplete: ${firstLine(e)}`)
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
			entry.notes.push(`Popups could not be checked ${when} the scenario: ${firstLine(e)}`);
		}
	}

	private async stopFilm(part: Part) {
		part.stopped = true;
		await within(() => part.device.film!.stop(), filmStopLimit(this.now() - part.started), 'Stopping the film').catch((e: unknown) => {
			process.stderr.write(`The film ${part.file} may be incomplete: ${firstLine(e)}\n`);
		});
	}

	/**
	 * At the end of the configuration: the last restarts counted, the film stopped and its chapters
	 * written. Safe to call more than once; never throws.
	 */
	finish(): Promise<void> {
		this.closing ??= this.close().catch((e: unknown) => {
			process.stderr.write(`The film's chapters were not written: ${firstLine(e)}\n`);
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
			if (!part.stopped) await this.stopFilm(part);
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
			process.stderr.write(`The report's ${what} hook failed: ${firstLine(error)}\n`);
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
