// Films of the simulator's screen: simctl records the raw screen, ffmpeg makes it small (8 frames a
// second, at most 1280 pixels) and upright. simctl keeps the portrait sensor's
// pixels when the simulator is turned to landscape, as its screenshots do (geometry.ts `orient`), so
// such a film is turned a quarter counter-clockwise.
import { spawn, type ChildProcess } from 'node:child_process';
import { rename, rm } from 'node:fs/promises';
import { messageOf } from '../../errors.ts';
import { ffmpegPath } from '../../ffmpeg.ts';
import { exited } from '../../time.ts';
import type { IosDevice } from './device.ts';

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
function runFfmpeg(args: string[], timeout = 15 * 60000, allowFailure = false): Promise<string> {
	return new Promise((resolve, reject) => {
		const child = spawn(ffmpegPath(), args, { stdio: ['ignore', 'ignore', 'pipe'] });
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

/** A film being recorded: simctl's raw file, and the film it becomes. */
export interface Film {
	child: ChildProcess;
	raw: string;
	out: string;
	landscape: boolean;
}

type View = Pick<IosDevice, 'core' | 'token'>;

/** Starts recording the screen, once simctl says it records. */
export async function filmStart(d: View, file: string) {
	const { core } = d;
	await filmStop(d);
	const raw = `${file}.raw.mp4`;
	d.token.check('film');
	const child = spawn('xcrun', ['simctl', 'io', core.sim.udid, 'recordVideo', '--codec=h264', '--force', raw], { stdio: ['ignore', 'pipe', 'pipe'] });
	const film: Film = { child, raw, out: file, landscape: core.state.orientation === 'landscape' };
	core.film = film;
	const kill = () => child.kill('SIGKILL');
	process.once('exit', kill);
	child.once('exit', () => process.off('exit', kill));
	let said = '';
	await new Promise<void>((resolve, reject) => {
		// simctl says when it records; one that says nothing is given ten seconds.
		const timer = setTimeout(resolve, 10000);
		const hear = (chunk: Buffer) => {
			said = (said + chunk.toString()).slice(-4000);
			if (/Recording started/i.test(said)) {
				clearTimeout(timer);
				resolve();
			}
		};
		child.stdout?.on('data', hear);
		child.stderr?.on('data', hear);
		child.once('error', (error) => {
			clearTimeout(timer);
			if (core.film === film) core.film = undefined;
			reject(error);
		});
		child.once('exit', (code) => {
			clearTimeout(timer);
			if (core.film === film) core.film = undefined;
			reject(Error(`simctl stopped recording at once (${code}): ${said.slice(-500)}`));
		});
	});
}

/** Ends the recording and makes the film small and upright; a raw film is kept if that fails. */
export async function filmStop(d: View) {
	d.token.check('film');
	const film = d.core.film;
	d.core.film = undefined;
	if (!film) return;
	const { child } = film;
	if (child.exitCode === null && child.signalCode === null) {
		// simctl finishes the file on an interrupt.
		child.kill('SIGINT');
		await exited(child, 20000);
	}
	// Made beside the film's name, and given it only whole: an encoder stopped half way leaves no film
	// that will not play, and the raw recording takes its place.
	const making = `${film.out}.making.mp4`;
	try {
		const size = videoSize(await runFfmpeg(['-hide_banner', '-i', film.raw], 60000, true));
		await runFfmpeg(encodeArgs(film.raw, making, needsTurn(size, film.landscape)));
		await rename(making, film.out);
		await rm(film.raw, { force: true });
	} catch (error) {
		await rm(making, { force: true }).catch(() => {});
		await rename(film.raw, film.out).catch(() => {});
		throw Error(`The film was kept as simctl recorded it: ${messageOf(error)}`);
	}
}
