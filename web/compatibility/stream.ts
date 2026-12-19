import { execFileSync } from 'node:child_process';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';

/** Where the demo's recordings come from, and the length it gives them. */
export const STREAM = 'https://test-streams.mux.dev/x36xhzz';
const SECONDS = 635;

const folder = tmpdir() + '/mybicocca-stream-2';
const types: Record<string, string> = { m3u8: 'application/vnd.apple.mpegurl', ts: 'video/mp2t' };

/**
 * A recording made here, so the player is tested without the Internet: the emulators often could not
 * reach the public stream, and then there was no player to test.
 */
function make() {
	if (existsSync(folder + '/ready.m3u8')) return;
	rmSync(folder, { recursive: true, force: true });
	mkdirSync(folder, { recursive: true });
	// One plain colour: the presses on a phone look for markers of their own colours in its pictures.
	execFileSync(createRequire(import.meta.url)('ffmpeg-static'), [
		...['-hide_banner', '-loglevel', 'error'],
		...['-f', 'lavfi', '-i', 'color=c=0x33506b:size=256x144:rate=10'],
		...['-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=44100'],
		...['-t', String(SECONDS), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '40'],
		...['-profile:v', 'baseline', '-pix_fmt', 'yuv420p', '-g', '60'],
		...['-c:a', 'aac', '-b:a', '32k', '-ac', '2'],
		...['-f', 'hls', '-hls_time', '6', '-hls_playlist_type', 'vod'],
		...['-hls_segment_filename', folder + '/%03d.ts', '-master_pl_name', 'master.m3u8'],
		folder + '/ready.m3u8'
	]);
}

/** Answers for the stream, of which every quality is the same here. */
export function stream(req: IncomingMessage, res: ServerResponse) {
	const name = req.url!.match(/^\/__ci\/stream\/(?:url_\d+\/)?([\w]+\.(m3u8|ts))$/);
	if (!name) return false;
	make();
	const [, file, kind] = name;
	const path = folder + '/' + (kind === 'ts' ? file : 'ready.m3u8');
	if (!existsSync(path)) return (res.writeHead(404).end(), true);
	res.setHeader('Content-Type', types[kind]);
	res.setHeader('Cache-Control', 'no-store');
	res.end(readFileSync(path));
	return true;
}
