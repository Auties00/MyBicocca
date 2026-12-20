// A scenario's film stays one file, though the browser may restart in the middle of it: the device
// records in parts and joins them when the film stops, with ffmpeg's concat demuxer and no
// re-encoding (the parts come from the same recorder, with the same codec and size).
import { execFile } from 'node:child_process';
import { rename, rm, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';

/** ffmpeg-static's binary (a CommonJS module that exports its path). */
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static') as string | null;

/** The file of a film's n-th part. */
export const partOf = (file: string, n: number) => `${file}.part${n}.mp4`;

/** Joins the parts into `file` and deletes them; one part is simply renamed. */
export async function joinFilms(parts: string[], file: string): Promise<void> {
	if (!parts.length) return;
	if (parts.length === 1) {
		await rename(parts[0], file);
		return;
	}
	if (!ffmpeg) throw Error('No ffmpeg for joining the film parts (ffmpeg-static has no binary for this system)');
	const list = `${file}.parts.txt`;
	await writeFile(list, parts.map((p) => `file '${p.replace(/'/g, `'\\''`)}'`).join('\n') + '\n');
	try {
		await promisify(execFile)(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', file], {
			timeout: 300_000,
			killSignal: 'SIGKILL'
		});
	} finally {
		await rm(list, { force: true });
	}
	for (const part of parts) await rm(part, { force: true });
}
