import { createRequire } from 'node:module';

/** The ffmpeg binary ffmpeg-static installed; throws, saying so, on a system it has none for. */
export function ffmpegPath(): string {
	const path = createRequire(import.meta.url)('ffmpeg-static') as string | null;
	if (!path) throw Error('ffmpeg-static has no binary for this system');
	return path;
}
