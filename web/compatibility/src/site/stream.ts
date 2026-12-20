// A recording made on this machine, so the player is tested without the Internet: the emulators often
// could not reach the public stream, and then there was no player to test. The demo build plays it
// when built with `VITE_DEMO_STREAM=/__ci/stream` (the app's
// lib/demo/fixtures/kaltura/playback.course.ts and features/course/video/stream.svelte.ts); its
// playlists and segments are answered here.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

/** Where the site serves the recording, and the value the demo build's `VITE_DEMO_STREAM` takes. */
export const STREAM_PATH = '/__ci/stream';
/** The length the demo gives its recording. */
const SECONDS = 635;
/** The playlist ffmpeg writes; every quality the player asks for is answered with it. */
const PLAYLIST = 'ready.m3u8';
/** Far more than ffmpeg takes for the demo's ten minutes (seconds on a runner). */
const MAKING = 5 * 60_000;

const TYPES = { m3u8: 'application/vnd.apple.mpegurl', ts: 'video/mp2t' } as const;
const run = promisify(execFile);

export class Recording {
	/** Where the recording is kept between runs; made once, on first use. */
	readonly folder: string;
	/** Its length: the demo's own, by default. */
	readonly seconds: number;
	#made?: Promise<void>;
	#stopping = new AbortController();

	constructor(folder = join(tmpdir(), 'mybicocca-stream-3'), seconds = SECONDS) {
		this.folder = folder;
		this.seconds = seconds;
	}

	/** Makes the recording if no earlier run left one; one at a time, retried after a failure. */
	ready(): Promise<void> {
		this.#made ??= this.#make().catch((error: unknown) => {
			this.#made = undefined;
			throw error;
		});
		return this.#made;
	}

	/** Stops ffmpeg if it is making the recording (the site closing); a later `ready` starts again. */
	stop() {
		this.#stopping.abort();
		this.#stopping = new AbortController();
	}

	async #make() {
		if (existsSync(join(this.folder, PLAYLIST))) return;
		// A folder without its playlist is what an older suite or an interrupted copy left: made again.
		await rm(this.folder, { recursive: true, force: true });
		// Written beside the folder and moved in whole, so an interrupted run leaves no half recording.
		const part = `${this.folder}.part-${randomUUID()}`;
		await mkdir(part, { recursive: true });
		try {
			const ffmpeg = createRequire(import.meta.url)('ffmpeg-static') as string | null;
			if (!ffmpeg) throw Error('ffmpeg-static has no binary for this system');
			// One plain colour: the presses on a phone look for markers of their own colours in its pictures.
			// The same AAC-LC sound at every quality (the demo's fixture names AAC-LC for each).
			await run(
				ffmpeg,
				[
					...['-hide_banner', '-loglevel', 'error'],
					...['-f', 'lavfi', '-i', 'color=c=0x33506b:size=256x144:rate=10'],
					...['-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=44100'],
					...['-t', String(this.seconds), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '40'],
					...['-profile:v', 'baseline', '-pix_fmt', 'yuv420p', '-g', '60'],
					...['-c:a', 'aac', '-b:a', '32k', '-ac', '2'],
					...['-f', 'hls', '-hls_time', '6', '-hls_playlist_type', 'vod'],
					...['-hls_segment_filename', join(part, '%03d.ts')],
					join(part, PLAYLIST)
				],
				{ timeout: MAKING, killSignal: 'SIGKILL', signal: this.#stopping.signal }
			);
			try {
				await rename(part, this.folder);
			} catch (error) {
				// Another process made it meanwhile: keep theirs.
				if (!existsSync(join(this.folder, PLAYLIST))) throw error;
			}
		} finally {
			await rm(part, { recursive: true, force: true });
		}
	}

	/**
	 * The answer for a path under `/__ci/stream`: any playlist (`x36xhzz.m3u8`, `url_0/…m3u8`) is the
	 * one playlist, and segments are its files. Undefined for any other path.
	 */
	async answer(path: string): Promise<Response | undefined> {
		const name = path.match(/^\/__ci\/stream\/(?:url_\d+\/)?(\w+)\.(m3u8|ts)$/);
		if (!name) return undefined;
		const [, file, kind] = name as unknown as [string, string, keyof typeof TYPES];
		await this.ready();
		const body = await readFile(join(this.folder, kind === 'ts' ? `${file}.ts` : PLAYLIST)).catch(
			() => undefined
		);
		if (!body) return new Response('No such segment', { status: 404 });
		return new Response(body, {
			headers: { 'Content-Type': TYPES[kind], 'Cache-Control': 'no-store' }
		});
	}
}
