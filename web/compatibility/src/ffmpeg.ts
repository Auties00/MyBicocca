import { createRequire } from 'node:module';

/** The ffmpeg binary ffmpeg-static installed; throws, saying so, on a system it has none for. */
export function ffmpegPath(): string {
	const path = createRequire(import.meta.url)('ffmpeg-static') as string | null;
	if (!path) throw Error('ffmpeg-static has no binary for this system');
	return path;
}

/**
 * ffmpeg's arguments that make a film small: 8 frames a second, at most 1280 pixels, starting at once on the web; `turn`ed a quarter counter-clockwise if asked. With `filled` a stretch cut with
 * `-noaccurate_seek` starts at its cut with the picture that stood there: a simulator's recording has frames only where the screen changed.
 */
export function smallFilm(turn = false, filled = false): string[] {
	const scale = "scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))',pad=ceil(iw/2)*2:ceil(ih/2)*2";
	return ['-an', '-r', '8', '-vf', `${filled ? 'fps=8:start_time=0,' : ''}${turn ? 'transpose=2,' : ''}${scale}`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '33', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
}

/**
 * Whether a configuration's recording is left as it is when it stops: on GitHub's runners only the failed scenarios' stretches
 * of it are kept, and made small as they are cut out (report/trim.ts). Making the whole of a 2-hour film small first took a hosted Mac
 * 6 to 15 minutes at the end of its job.
 */
export const recordingStays = () => process.env.GITHUB_ACTIONS === 'true';

/** The video's size from what `ffmpeg -i` says about its first video stream. */
export function videoSize(said: string): { width: number; height: number } | undefined {
	const match = /Stream #\S+.*Video:.*?\b(\d{2,5})x(\d{2,5})\b/.exec(said);
	return match ? { width: Number(match[1]), height: Number(match[2]) } : undefined;
}

/** Whether a film recorded while turned to landscape still has the portrait sensor's shape. */
export function needsTurn(size: { width: number; height: number } | undefined, landscape: boolean) {
	return landscape && !!size && size.height > size.width;
}
