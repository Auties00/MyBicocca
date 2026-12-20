// A film's chapters, one per scenario: as WebVTT beside the film, and embedded in it with ffmpeg.
import { execFile } from 'node:child_process';
import { rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ffmpegPath } from '../ffmpeg.ts';

const run = promisify(execFile);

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

/** Puts the chapters into the film, without encoding it again. */
export async function embed(results: string, file: string, chapters: Chapter[]) {
	const ffmpeg = ffmpegPath();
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
