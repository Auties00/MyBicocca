// Films of the simulator's screen: simctl records the raw screen, ffmpeg makes it small (8 frames a
// second, at most 1280 pixels, as record.ts did) and upright. simctl keeps the portrait sensor's
// pixels when the simulator is turned to landscape, as its screenshots do (geometry.ts `orient`), so
// such a film is turned a quarter counter-clockwise.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

export const ffmpeg = (): string => createRequire(import.meta.url)('ffmpeg-static') as string;

/** The video's size from what `ffmpeg -i` says about its first video stream. */
export function videoSize(said: string): { width: number; height: number } | undefined {
	const match = /Stream #\S+.*Video:.*?\b(\d{2,5})x(\d{2,5})\b/.exec(said);
	return match ? { width: Number(match[1]), height: Number(match[2]) } : undefined;
}

/** Whether a film recorded while turned to landscape still has the portrait sensor's shape. */
export function needsTurn(size: { width: number; height: number } | undefined, landscape: boolean) {
	return landscape && !!size && size.height > size.width;
}

export function encodeArgs(raw: string, out: string, turn: boolean): string[] {
	const scale = "scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))',pad=ceil(iw/2)*2:ceil(ih/2)*2";
	return [
		'-y',
		'-loglevel',
		'error',
		'-i',
		raw,
		'-an',
		'-r',
		'8',
		'-vf',
		turn ? `transpose=2,${scale}` : scale,
		'-c:v',
		'libx264',
		'-preset',
		'veryfast',
		'-crf',
		'33',
		'-pix_fmt',
		'yuv420p',
		'-movflags',
		'+faststart',
		out
	];
}

/** Runs ffmpeg; resolves with what it said on stderr, or rejects with it. */
export function runFfmpeg(args: string[], timeout = 15 * 60000, allowFailure = false): Promise<string> {
	return new Promise((resolve, reject) => {
		const child = spawn(ffmpeg(), args, { stdio: ['ignore', 'ignore', 'pipe'] });
		let said = '';
		const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
		child.stderr.on('data', (chunk: Buffer) => (said = (said + chunk.toString()).slice(-20000)));
		child.on('error', (error) => {
			clearTimeout(timer);
			reject(error);
		});
		child.on('close', (code) => {
			clearTimeout(timer);
			if (code === 0 || allowFailure) resolve(said);
			else reject(Error(`ffmpeg ended with ${code}: ${said.slice(-1000)}`));
		});
	});
}
