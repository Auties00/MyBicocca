// What a target's results folder keeps before the job uploads it. A run has some 300 targets, and
// their films alone were over 100 GB: what passed needs none.
//
// - Films: only the failed scenarios'. A film of its own (Android) stays or goes whole; from a
//   configuration's one film (desktops, iOS) each failed scenario is cut out, without encoding it
//   again, into `films/`, as Android has them. Together about FILMS_LIMIT a target, in the order
//   the scenarios ran: a target on which hundreds fail shows the first ones, and a note says so.
// - Where the run did not end (a job stopped, a process gone), the scenario that held it up is in no
//   report: the film's last minutes stay as the configuration's film.
// - Never a browser's profile, nor a recording a stopped job left half made.
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import type { CTRFReport } from 'ctrf';
import { firstLine } from '../errors.ts';
import { ffmpegPath } from '../ffmpeg.ts';
import { type DeviceExtra, ScenarioExtra } from './contract.ts';
import { REPORT_FILE, posix, slug } from './names.ts';

/** Once a target's films take this many bytes, no further one is kept. */
export const FILMS_LIMIT = 300_000_000;
/** How long cutting films may take in all: a cancelled job has five minutes left for everything. */
const CUTTING = 180_000;
/** Kept of a film before and after its scenario, in milliseconds. */
const BEFORE = 2000;
const AFTER = 5000;
/** Kept of the end of a film whose run did not end. */
const LAST = 180_000;

const FILM = /\.(mp4|mkv|mov|webm)$/i;
/** Files and folders every Chromium or Firefox profile has at its top. */
const PROFILE = new Set(['Local State', 'First Run', 'Last Version', 'prefs.js', 'cookies.sqlite']);

/** Whether a folder is a browser's profile, or where the desktop device makes them. */
const isProfile = (path: string, inside: string[]) => /^profiles-/.test(basename(path)) || inside.some((name) => PROFILE.has(name));

/** Every file under the folder; folders that are browser profiles are deleted instead, and counted. */
function sweep(root: string) {
	const files: string[] = [];
	let profiles = 0;
	const walk = (dir: string) => {
		const inside = readdirSync(dir, { withFileTypes: true });
		if (dir !== root && isProfile(dir, inside.map((e) => e.name))) {
			rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
			profiles++;
			return;
		}
		for (const entry of inside) {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) walk(path);
			else files.push(path);
		}
	};
	walk(root);
	return { files, profiles };
}

/** How long a film is, in milliseconds; endless for a recording cut off before it said so. */
function lengthOf(film: string) {
	const said = spawnSync(ffmpegPath(), ['-hide_banner', '-i', film], { encoding: 'utf8', timeout: 30_000 }).stderr;
	const [, h, m, s] = /Duration: (\d+):(\d+):([\d.]+)/.exec(said) ?? [];
	return h === undefined ? Infinity : (Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000;
}

/** Copies a stretch of a film into a file of its own; it starts at the frame its encoder can start at. */
async function cut(film: string, out: string, from: number, ms: number, timeout: number) {
	const s = (n: number) => (n / 1000).toFixed(3);
	const done = promisify(execFile)(
		ffmpegPath(),
		['-y', '-loglevel', 'error', '-ss', s(from), '-i', film, '-t', s(ms), '-map', '0:v:0', '-map_chapters', '-1', '-c', 'copy', '-movflags', '+faststart', out],
		{ timeout, killSignal: 'SIGKILL' }
	);
	await done.catch((error: { killed?: boolean; stderr?: string }) => {
		// ffmpeg's own last words, without the runner's paths: this is read in the public report.
		const said = (error.stderr ?? '').trim().split('\n').at(-1)!.replaceAll(film, basename(film)).replaceAll(out, basename(out));
		throw Error(error.killed ? `cutting it took longer than ${Math.round(timeout / 1000)} s` : `ffmpeg: ${said || 'no reason given'}`);
	});
	if (statSync(out).size <= 1000) throw Error('nothing of it was filmed');
}

/**
 * The end of the newest film of a run that did not end, as `films/the-end.mp4` in its folder; an
 * Android scenario's own film as it is. Undefined when nothing was filmed.
 */
async function keepEnd(dir: string, films: string[], timeout: number) {
	// A recording still there comes before its small film, which it outlives only half made.
	const recording = (f: string) => Number(/\.raw\.\w+$/.test(f));
	const newest = films
		.filter((f) => size(f) > 1000 && !/\.making\.mp4$/.test(f))
		.sort((a, b) => recording(b) - recording(a) || statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
	if (!newest) return undefined;
	if (basename(dirname(newest)) === 'films') return newest;
	const out = join(dir, 'films/the-end.mp4');
	const whole = join(dir, 'films/whole.mp4');
	await mkdir(join(dir, 'films'), { recursive: true });
	try {
		let film = newest;
		let length = lengthOf(film);
		// A recording broken off does not say how long it is; its copy does.
		if (length === Infinity) {
			await cut(film, whole, 0, 86_400_000, timeout);
			film = whole;
			length = lengthOf(film);
		}
		await cut(film, out, Math.max(0, length - LAST), LAST + AFTER, timeout);
	} finally {
		rmSync(whole, { force: true });
	}
	return out;
}

const size = (path: string) => {
	try {
		return statSync(path).size;
	} catch {
		return 0;
	}
};

/** Trims a target's results folder in place; returns what is left of its films, and of all. */
export async function trim(root: string, { limit = FILMS_LIMIT, cutting = CUTTING }: { limit?: number; cutting?: number } = {}) {
	const { files, profiles } = sweep(root);
	const until = Date.now() + cutting;
	const lengths = new Map<string, number>();
	const kept = new Set<string>();
	let bytes = 0;
	let left = 0;
	/** The folders whose run did not end, each with its report when it can be read. */
	const unended = new Map<string, CTRFReport | undefined>();
	/** A folder's films: beside its report, or its scenarios' own in `films/`. */
	const filmsOf = (dir: string) => files.filter((f) => FILM.test(f) && [dir, join(dir, 'films')].includes(dirname(f)));
	for (const dir of new Set(files.filter((f) => FILM.test(f)).map((f) => (basename(dirname(f)) === 'films' ? dirname(dirname(f)) : dirname(f)))))
		if (!existsSync(join(dir, REPORT_FILE))) unended.set(dir, undefined);
	for (const file of files.filter((f) => basename(f) === REPORT_FILE)) {
		const dir = dirname(file);
		let report: CTRFReport;
		try {
			report = JSON.parse(readFileSync(file, 'utf8')) as CTRFReport;
			if (!Array.isArray(report.results?.tests)) throw Error('it has no tests');
		} catch {
			// Publish names a report it cannot read; its films cannot be told apart either.
			unended.set(dir, undefined);
			continue;
		}
		const device = report.results.environment?.extra as Partial<DeviceExtra> | undefined;
		for (const [i, t] of report.results.tests.entries()) {
			const extra = ScenarioExtra.safeParse(t.extra ?? {}).data;
			const name = extra?.film ?? (extra?.filmAt === undefined ? undefined : device?.film);
			if (!extra || !name) continue;
			const own = name.startsWith('films/');
			const drop = () => {
				delete extra.film;
				delete extra.filmAt;
				t.attachments = t.attachments?.filter((a) => a.name !== 'film');
				if (!t.attachments?.length) delete t.attachments;
			};
			// Of a scenario that was not run, or was over at once, there is nothing to see.
			const failed = (t.status === 'failed' || t.status === 'other') && !/^Not run\b/.test(t.message ?? '');
			let film = join(dir, name);
			if (failed && bytes >= limit) {
				left++;
				extra.notes.push(`Its film was not kept: this target's films had reached ${Math.round(limit / 1_000_000)} MB`);
				drop();
			} else if (failed) {
				try {
					if (!own) {
						// The recording goes once its small film is whole: still there, the job was stopped before,
						// and the small one, if any, is broken off.
						const raw = [film.replace(FILM, '.raw.mkv'), film.replace(FILM, '.raw.mov'), `${film}.raw.mp4`, film].find((f) => size(f) > 1000);
						if (!raw) throw Error('it is not there');
						const wait = until - Date.now();
						if (wait <= 0) throw Error('no time was left to cut it');
						const from = Math.max(0, (extra.filmAt ?? 0) - BEFORE);
						// Past its end ffmpeg would copy the film's last seconds, another scenario's.
						if (!lengths.has(raw)) lengths.set(raw, lengthOf(raw));
						if (from >= lengths.get(raw)!) throw Error('it had ended before');
						const piece = `films/${String(i + 1).padStart(3, '0')}-${slug(t.name)}.mp4`;
						await mkdir(join(dir, 'films'), { recursive: true });
						await cut(raw, join(dir, piece), from, (extra.filmAt ?? 0) - from + t.duration + AFTER, wait);
						film = join(dir, piece);
						extra.film = piece;
						extra.filmAt = (extra.filmAt ?? 0) - from;
						t.attachments = [...(t.attachments ?? []).filter((a) => a.name !== 'film'), { name: 'film', contentType: 'video/mp4', path: piece }];
					}
					kept.add(film);
					bytes += size(film);
				} catch (error) {
					extra.notes.push(`No film: ${firstLine(error)}`);
					drop();
				}
			} else drop();
			t.extra = extra as Record<string, unknown>;
		}
		if (device) delete device.film;
		if (device?.ended === undefined) unended.set(dir, report);
		writeFileSync(file, JSON.stringify(report, null, '\t'));
	}
	for (const [dir, report] of unended) {
		let said: string;
		try {
			const end = await keepEnd(dir, filmsOf(dir), Math.max(10_000, until - Date.now()));
			if (!end) continue;
			if (!kept.has(end)) bytes += size(end);
			kept.add(end);
			const device = report?.results.environment?.extra as Partial<DeviceExtra> | undefined;
			if (device) device.film = posix(relative(dir, end));
			said = 'The run did not end: the configuration’s film is its last minutes';
		} catch (error) {
			said = `The run did not end, and its last minutes could not be kept: ${firstLine(error)}`;
		}
		if (!report) continue;
		report.results.errors = [...(report.results.errors ?? []), { message: said }];
		writeFileSync(join(dir, REPORT_FILE), JSON.stringify(report, null, '\t'));
	}
	for (const file of files) {
		const chapters = file.endsWith('.vtt') && files.includes(file.replace(/\.vtt$/, '.mp4'));
		if ((FILM.test(file) || chapters) && !kept.has(file)) rmSync(file, { force: true });
	}
	for (const dir of new Set(files.filter((f) => FILM.test(f)).map((f) => dirname(f)))) if (!readdirSync(dir).length) rmSync(dir, { recursive: true });
	return { films: kept.size, bytes, left, profiles };
}
