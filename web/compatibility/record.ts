import { spawn, spawnSync, type ChildProcess, type ChildProcessByStdio } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Readable, Writable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { adb } from './device.ts';
import { RESULTS } from './report.ts';

const ffmpeg = (): string => createRequire(import.meta.url)('ffmpeg-static');

/** A recorder started here: its keys go in, what it says comes out. */
type Recorder = ChildProcessByStdio<Writable, null, Readable>;
/** Stops a recording and gives the files it left. */
type Stop = () => Promise<string[]>;

async function ended(child: ChildProcess, ms = 20000) {
	if (child.exitCode !== null || child.signalCode !== null) return;
	await Promise.race([new Promise((done) => child.once('exit', done)), delay(ms)]);
	if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
}

/* Android records three minutes at most, so one recording follows the other. */
function android(): Stop {
	const parts: string[] = [];
	let stopped = false;
	const loop = (async () => {
		for (let i = 0; !stopped && i < 60; i++) {
			const file = `/data/local/tmp/ci-${i}.mp4`;
			parts.push(file);
			const child = spawn(
				'adb',
				['shell', 'screenrecord', '--bit-rate', '2000000', '--time-limit', '170', file],
				{ stdio: 'ignore' }
			);
			const started = Date.now();
			await new Promise((done) => child.once('exit', done));
			// A device that cannot record must not keep trying all along.
			if (!stopped && Date.now() - started < 3000) await delay(5000);
		}
	})();
	return async () => {
		stopped = true;
		await adb('shell', 'pkill', '-INT', 'screenrecord').catch(() => {});
		await Promise.race([loop, delay(15000)]);
		const files: string[] = [];
		for (const [i, part] of parts.entries()) {
			const file = `${RESULTS}/part-${i}.mp4`;
			await adb('pull', part, file)
				.then(() => files.push(file))
				.catch(() => {});
			await adb('shell', 'rm', '-f', part).catch(() => {});
		}
		return files;
	};
}

function command(
	program: string,
	args: string[],
	file: string,
	stop: (child: Recorder) => void
): Stop {
	const child = spawn(program, args, { stdio: ['pipe', 'ignore', 'pipe'] });
	let log = '';
	child.stderr.on('data', (text) => (log = (log + text).slice(-2000)));
	child.on('error', (error) => (log += error.message));
	child.stdin.on('error', () => {});
	return async () => {
		stop(child);
		await ended(child);
		if (!existsSync(file))
			console.warn('No recording:', log.trim().split('\n').slice(-4).join(' '));
		return existsSync(file) ? [file] : [];
	};
}

/**
 * Films the screen of the device under test, browser bars included, until the returned function is
 * called. It leaves one small `video.mp4`. A recording that fails is reported and fails nothing.
 */
export function record(kind: 'desktop' | 'android' | 'ios') {
	const raw =
		RESULTS + '/raw.' + (process.platform === 'darwin' && kind === 'desktop' ? 'mov' : 'mp4');
	const interrupt = (child: Recorder) => child.kill('SIGINT');
	const quit = (child: Recorder) => child.stdin.write('q');
	const grab = (...input: string[]) =>
		command(
			ffmpeg(),
			[
				'-y',
				'-loglevel',
				'error',
				'-framerate',
				'8',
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
			],
			raw,
			quit
		);
	const stop =
		kind === 'android'
			? android()
			: kind === 'ios'
				? command(
						'xcrun',
						['simctl', 'io', process.env.UDID!, 'recordVideo', '--codec=h264', '--force', raw],
						raw,
						interrupt
					)
				: process.platform === 'darwin'
					? command('screencapture', ['-v', '-x', raw], raw, interrupt)
					: process.platform === 'win32'
						? grab('-f', 'gdigrab', '-i', 'desktop')
						: grab('-f', 'x11grab', '-i', process.env.DISPLAY ?? ':0');
	return async () => {
		try {
			const files = await stop();
			if (!files.length) return;
			const list = RESULTS + '/parts.txt';
			writeFileSync(list, files.map((f) => `file '${f.split('/').pop()}'`).join('\n'));
			const { status, stderr } = spawnSync(
				ffmpeg(),
				[
					'-y',
					'-loglevel',
					'error',
					'-f',
					'concat',
					'-safe',
					'0',
					'-i',
					list,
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
					RESULTS + '/video.mp4'
				],
				{ encoding: 'utf8', timeout: 900000 }
			);
			if (status) console.warn('The recording was not converted:', stderr?.slice(-600));
			else for (const file of [...files, list]) rmSync(file, { force: true });
		} catch (error) {
			console.warn('No recording:', (error as Error).message);
		}
	};
}
