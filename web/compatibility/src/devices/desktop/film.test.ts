// Films a synthetic source (ffmpeg's test pattern), never the screen: the parts that grab the
// screen differ only in their input arguments, checked here as data.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { run } from '../../core/process.ts';
import { ffmpegPath, videoSize } from '../../ffmpeg.ts';
import { Film, grabInput } from './film.ts';

const folder = mkdtempSync(join(tmpdir(), 'ci-film-'));
after(() => rmSync(folder, { recursive: true, force: true }));

describe('films', () => {
	it('grabs the X display or the Windows desktop, whole or in part', () => {
		assert.deepEqual(grabInput('linux', ':50'), ['-f', 'x11grab', '-framerate', '8', '-i', ':50']);
		assert.deepEqual(grabInput('linux', ':50', { x: 10, y: 20, width: 301, height: 200 }), [
			'-f',
			'x11grab',
			'-framerate',
			'8',
			'-video_size',
			'300x200',
			'-i',
			':50+10,20'
		]);
		assert.deepEqual(grabInput('win32', '', { x: 40, y: 30, width: 640, height: 480 }), [
			'-f',
			'gdigrab',
			'-framerate',
			'8',
			'-offset_x',
			'40',
			'-offset_y',
			'30',
			'-video_size',
			'640x480',
			'-i',
			'desktop'
		]);
	});

	it('films, and leaves one small film', async () => {
		// `-re`: at the pace of a clock, as a screen comes, not as fast as ffmpeg can make it.
		// `-flush_packets`: written at once, so that the raw film's size says when filming began.
		const source = ['-re', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=8', '-flush_packets', '1'];
		const film = new Film(source);
		const file = join(folder, 'film.mp4');
		await film.start(file);
		// Timed from ffmpeg's first bytes: on a busy machine it may take seconds to start writing.
		const raw = join(folder, 'film.raw.mkv');
		for (const end = Date.now() + 30_000; !statSync(raw, { throwIfNoEntry: false })?.size; await delay(50))
			assert.ok(Date.now() < end, 'ffmpeg wrote nothing in 30 s');
		await delay(2500);
		await film.stop();
		assert.ok(existsSync(file));
		assert.ok(!existsSync(raw), 'the raw film is gone');
		// As iOS asks a film's size (ios/film.ts): with no film to make, ffmpeg says it and ends with 1, and no other code.
		const { stderr: probe } = await run(ffmpegPath(), ['-hide_banner', '-i', file], { limit: 60_000, accept: [1] });
		assert.deepEqual(videoSize(probe), { width: 320, height: 240 });
		const [, s] = probe.match(/Duration: 00:00:(\d+(?:\.\d+)?)/) ?? [];
		assert.ok(
			Number(s) > 1 && Number(s) < 10,
			probe.match(/Duration[^\n]*/)?.[0] ?? probe.slice(-300)
		);
	});
});
