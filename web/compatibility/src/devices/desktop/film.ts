// Films and stills of the desktop as the student sees it, the browser's own bars included: ffmpeg
// (ffmpeg-static) grabs the X display on Linux and the desktop on Windows; macOS has screencapture.
// The report module writes the scenarios' chapters into the film once it is stopped.
import { spawn, spawnSync, type ChildProcessByStdio } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { onExit } from './processes.ts';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';

export function ffmpeg(): string {
	return createRequire(import.meta.url)('ffmpeg-static') as string;
}

/** A part of the screen, in its pixels. */
export interface Region {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** ffmpeg's input arguments for the screen, or a part of it (Linux and Windows). */
export function grabInput(system: 'linux' | 'win32', display: string, region?: Region): string[] {
	const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);
	if (system === 'win32')
		return [
			'-f',
			'gdigrab',
			'-framerate',
			'8',
			...(region
				? [
						'-offset_x',
						String(region.x),
						'-offset_y',
						String(region.y),
						'-video_size',
						`${even(region.width)}x${even(region.height)}`
					]
				: []),
			'-i',
			'desktop'
		];
	return [
		'-f',
		'x11grab',
		'-framerate',
		'8',
		...(region ? ['-video_size', `${even(region.width)}x${even(region.height)}`] : []),
		'-i',
		region ? `${display}+${region.x},${region.y}` : display
	];
}

/** One still of the screen (or a part of it) as PNG. */
export function grabStill(region?: Region): Buffer {
	const folder = mkdtempSync(join(tmpdir(), 'ci-still-'));
	const file = join(folder, 'still.png');
	try {
		const [program, args] =
			process.platform === 'darwin'
				? [
						'screencapture',
						[
							'-x',
							...(region ? ['-R', `${region.x},${region.y},${region.width},${region.height}`] : []),
							file
						]
					]
				: [
						ffmpeg(),
						[
							'-y',
							'-loglevel',
							'error',
							...grabInput(
								process.platform as 'linux' | 'win32',
								process.env.DISPLAY ?? ':0',
								region
							),
							'-frames:v',
							'1',
							file
						]
					];
		const done = spawnSync(program, args, { encoding: 'utf8', timeout: 30000 });
		if (done.error) throw done.error;
		if (done.status !== 0 || !existsSync(file))
			throw Error(`${program} could not grab the screen: ${done.stderr?.trim()}`);
		return readFileSync(file);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

type Recorder = ChildProcessByStdio<Writable, null, Readable>;

/** The arguments that film the screen into a raw file, quickly enough to keep up. */
export function filmArgs(input: string[], raw: string): string[] {
	return [
		'-y',
		'-loglevel',
		'error',
		...input,
		'-c:v',
		'libx264',
		'-preset',
		'ultrafast',
		'-crf',
		'30',
		'-pix_fmt',
		'yuv420p',
		'-vf',
		'crop=trunc(iw/2)*2:trunc(ih/2)*2',
		raw
	];
}

/** The arguments that make the raw film small: at most 1280 pixels wide, starting at once on the web. */
export function shrinkArgs(raw: string, file: string): string[] {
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
		"scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))',pad=ceil(iw/2)*2:ceil(ih/2)*2",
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
		file
	];
}

async function ended(
	child: {
		exitCode: number | null;
		signalCode: string | null;
		once(event: 'exit', listener: () => void): unknown;
		kill(signal?: NodeJS.Signals): boolean;
	},
	ms = 20000
) {
	if (child.exitCode !== null || child.signalCode !== null) return;
	await Promise.race([new Promise<void>((done) => child.once('exit', () => done())), delay(ms)]);
	if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
}

/** A film of the screen, until stopped. A film that fails says why and fails nothing. */
export class Film {
	#child?: Recorder;
	#forget: () => void = () => {};
	#raw = '';
	#file = '';
	#log = '';
	/** When the film started (ms since the epoch), for chapters. */
	started = 0;
	private readonly input?: string[];
	/** `input`: ffmpeg's input arguments; tests film a synthetic source. */
	constructor(input?: string[]) {
		this.input = input;
	}

	async start(file: string) {
		if (this.#child) await this.stop();
		this.#file = file;
		this.#log = '';
		const mac = process.platform === 'darwin' && !this.input;
		this.#raw = file.replace(/\.\w+$/, '') + (mac ? '.raw.mov' : '.raw.mkv');
		const [program, args] = mac
			? ['screencapture', ['-v', '-x', this.#raw]]
			: [
					ffmpeg(),
					filmArgs(
						this.input ??
							grabInput(process.platform as 'linux' | 'win32', process.env.DISPLAY ?? ':0'),
						this.#raw
					)
				];
		const child = spawn(program, args, { stdio: ['pipe', 'ignore', 'pipe'] });
		child.stderr.on('data', (text: Buffer) => (this.#log = (this.#log + text).slice(-2000)));
		child.on('error', (error) => (this.#log += error.message));
		child.stdin.on('error', () => {});
		this.#child = child;
		// Ended with this process, even when a signal ends it first.
		this.#forget = onExit(() => child.kill('SIGKILL'));
		this.started = Date.now();
	}

	async stop() {
		const child = this.#child;
		if (!child) return;
		this.#child = undefined;
		this.#forget();
		if (process.platform === 'darwin' && !this.input) child.kill('SIGINT');
		else child.stdin.write('q');
		await ended(child);
		if (!existsSync(this.#raw)) {
			console.warn('No film:', this.#log.trim().split('\n').slice(-4).join(' '));
			return;
		}
		const done = spawnSync(ffmpeg(), shrinkArgs(this.#raw, this.#file), {
			encoding: 'utf8',
			timeout: 900000
		});
		if (done.status) console.warn('The film was not converted:', done.stderr?.slice(-600));
		else rmSync(this.#raw, { force: true });
	}
}
