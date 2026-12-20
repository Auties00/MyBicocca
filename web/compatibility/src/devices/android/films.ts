// Films of the emulator's screen through Appium's recorder, which joins its 3-minute screenrecord
// pieces with ffmpeg up to its 30-minute limit. A scenario's film stays one file, though the browser
// may restart in the middle of it: each start records a part of its own, and the parts are joined
// when the film stops, with ffmpeg's concat demuxer and no re-encoding (the parts come from the same
// recorder, with the same codec and size).
import { execFile } from 'node:child_process';
import { rename, rm, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { ffmpegPath } from '../../ffmpeg.ts';

/** The file of a film's n-th part. */
export const partOf = (file: string, n: number) => `${file}.part${n}.mp4`;

/** Joins the parts into `file` and deletes them; one part is simply renamed. */
export async function joinFilms(parts: string[], file: string): Promise<void> {
	if (!parts.length) return;
	if (parts.length === 1) {
		await rename(parts[0], file);
		return;
	}
	const list = `${file}.parts.txt`;
	await writeFile(list, parts.map((p) => `file '${p.replace(/'/g, `'\\''`)}'`).join('\n') + '\n');
	try {
		await promisify(execFile)(ffmpegPath(), ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', file], {
			timeout: 300_000,
			killSignal: 'SIGKILL'
		});
	} finally {
		await rm(list, { force: true });
	}
	for (const part of parts) await rm(part, { force: true });
}

/** Runs work with the device's UiAutomator2 session, in its turn among the session's commands. */
type WithSession = <T>(work: (session: WebdriverIO.Browser) => Promise<T>) => Promise<T>;

/** One scenario's film at a time, in parts across the browser's restarts. */
export class AppiumFilm {
	readonly #session: WithSession;
	/** The film being made: its file, and the parts recorded so far (one per browser start). */
	#film?: { file: string; parts: string[]; recording: boolean };

	constructor(session: WithSession) {
		this.#session = session;
	}

	async start(file: string): Promise<void> {
		if (this.#film) await this.stop();
		this.#film = { file, parts: [], recording: false };
		await this.resume();
	}

	/** Records a new part, after a browser restart ended the last one. */
	async resume(): Promise<void> {
		const film = this.#film;
		if (!film || film.recording) return;
		await this.#session((s) => s.startRecordingScreen({ timeLimit: '1800', bitRate: '4000000', forceRestart: true }));
		film.recording = true;
	}

	/** Ends the part being recorded and keeps it. */
	async pause(): Promise<void> {
		const film = this.#film;
		if (!film?.recording) return;
		film.recording = false;
		const video = await this.#session((s) => s.stopRecordingScreen());
		if (!video) return;
		const part = partOf(film.file, film.parts.length + 1);
		await writeFile(part, Buffer.from(video, 'base64'));
		film.parts.push(part);
	}

	async stop(): Promise<void> {
		const film = this.#film;
		if (!film) return;
		try {
			await this.pause();
		} finally {
			this.#film = undefined;
			await joinFilms(film.parts, film.file);
		}
	}
}
