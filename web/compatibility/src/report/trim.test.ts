import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { ffmpegPath } from '../ffmpeg.ts';
import { trim } from './trim.ts';

const root = mkdtempSync(join(tmpdir(), 'trim-'));
after(() => rmSync(root, { recursive: true, force: true }));

const put = (path: string, content: string | Buffer = 'x') => {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, content);
};
type Scenario = { name: string; status: string; duration: number; message?: string; extra: object; attachments?: object[] };
const report = (tests: Scenario[], film?: string, ended = true) =>
	JSON.stringify({ results: { tests, environment: { extra: { target: 't', ...(ended ? { ended: 9 } : {}), ...(film ? { film } : {}) } } } });
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as { results: { tests: Scenario[]; environment: { extra: { film?: string } }; errors?: { message: string }[] } };
const extra = (s: Scenario) => s.extra as { film?: string; filmAt?: number; notes?: string[] };
/** A minute of moving colour, as the suite's films are encoded. */
const filmed = (length: number, ...out: string[]) =>
	execFileSync(
		ffmpegPath(),
		['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc=size=320x200:rate=8:duration=${length}`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '33', '-pix_fmt', 'yuv420p', ...out],
		{ maxBuffer: 1e9 }
	);
const film = (path: string, length = 60) => {
	mkdirSync(dirname(path), { recursive: true });
	filmed(length, path);
};
/** A recording broken off, as a recorder that is killed leaves it: it never said how long it is. */
const brokenOff = filmed(260, '-f', 'matroska', '-').subarray(0, -10_000);
const seconds = (path: string) => {
	const [, m, s] = /Duration: \d+:(\d+):([\d.]+)/.exec(spawnSync(ffmpegPath(), ['-i', path], { encoding: 'utf8' }).stderr)!;
	return Number(m) * 60 + Number(s);
};

describe('what a target keeps of its results', () => {
	test('a scenario’s own film stays when it failed, and goes when it passed or was never run', async () => {
		const dir = join(root, 'android');
		const own = (n: number) => ({ film: `films/00${n}-a.mp4`, filmAt: 0 });
		put(
			join(dir, 'screen-1/ctrf.json'),
			report([
				{ name: 'fits', status: 'passed', duration: 5, extra: own(1), attachments: [{ name: 'film', contentType: 'video/mp4', path: 'films/001-a.mp4' }] },
				{ name: 'draws', status: 'failed', duration: 5, message: 'no map', extra: own(2), attachments: [{ name: 'film', contentType: 'video/mp4', path: 'films/002-a.mp4' }] },
				{ name: 'prints', status: 'failed', duration: 0, message: 'Not run: the job had no time left', extra: { ...own(3), outcome: { state: 'not-run', cause: { why: 'deadline', at: '2026-12-30T10:00:00.000Z' } } } }
			])
		);
		for (const n of [1, 2, 3]) put(join(dir, `screen-1/films/00${n}-a.mp4`), Buffer.alloc(5000));
		put(join(dir, 'screen-1/evidence/002-draws.png'));
		const did = await trim(dir);
		assert.deepEqual([did.films, did.bytes, did.left], [1, 5000, 0]);
		assert.deepEqual(readdirSync(join(dir, 'screen-1/films')), ['002-a.mp4']);
		assert.ok(existsSync(join(dir, 'screen-1/evidence/002-draws.png')), 'evidence stays');
		const [passed, failed, notRun] = read(join(dir, 'screen-1/ctrf.json')).results.tests;
		assert.equal(extra(passed).film, undefined);
		assert.equal(passed.attachments, undefined);
		assert.equal(extra(failed).film, 'films/002-a.mp4');
		assert.equal(failed.attachments?.length, 1);
		assert.equal(extra(notRun).film, undefined);
	});

	test('an interrupted scenario keeps its film, as what the stop cut into', async () => {
		const dir = join(root, 'stopped');
		put(join(dir, 'ctrf.json'), report([{ name: 'cut', status: 'other', duration: 5, message: 'Interrupted: the job was stopped (SIGINT)', extra: { film: 'films/001-cut.mp4', filmAt: 0 } }], undefined, false));
		put(join(dir, 'films/001-cut.mp4'), Buffer.alloc(5000));
		await trim(dir);
		assert.equal(extra(read(join(dir, 'ctrf.json')).results.tests[0]).film, 'films/001-cut.mp4');
	});

	test('the first failures’ films are kept up to the limit, and the others say why theirs is not', async () => {
		const dir = join(root, 'many');
		put(join(dir, 'ctrf.json'), report([1, 2, 3].map((n) => ({ name: `s${n}`, status: 'failed', duration: 5, message: 'x', extra: { film: `films/${n}.mp4`, filmAt: 0 } }))));
		for (const n of [1, 2, 3]) put(join(dir, `films/${n}.mp4`), Buffer.alloc(5000));
		const did = await trim(dir, { limit: 10_000 });
		assert.deepEqual([did.films, did.left], [2, 1]);
		assert.deepEqual(readdirSync(join(dir, 'films')), ['1.mp4', '2.mp4']);
		assert.match(extra(read(join(dir, 'ctrf.json')).results.tests[2]).notes![0], /film was not kept/);
	});

	test('a failed scenario is cut out of the configuration’s one film, which goes', async () => {
		const dir = join(root, 'desktop');
		film(join(dir, 'film.mp4'));
		put(join(dir, 'film.vtt'));
		put(
			join(dir, 'ctrf.json'),
			report(
				[
					{ name: 'fits', status: 'passed', duration: 10_000, extra: { filmAt: 0 } },
					{ name: 'The exam dialog fits', status: 'failed', duration: 10_000, message: 'cut off', extra: { filmAt: 40_000 } },
					{ name: 'after the film', status: 'failed', duration: 10_000, message: 'x', extra: { filmAt: 400_000 } }
				],
				'film.mp4'
			)
		);
		await trim(dir);
		assert.deepEqual(readdirSync(dir).sort(), ['ctrf.json', 'films']);
		const { tests, environment } = read(join(dir, 'ctrf.json')).results;
		assert.equal(environment.extra.film, undefined);
		assert.equal(extra(tests[1]).film, 'films/002-the-exam-dialog-fits.mp4');
		assert.equal(extra(tests[1]).filmAt, 2000);
		const piece = join(dir, 'films/002-the-exam-dialog-fits.mp4');
		assert.ok(seconds(piece) >= 16 && seconds(piece) < 60, `${seconds(piece)} s`);
		assert.match(extra(tests[2]).notes![0], /^No film: /);
	});

	test('a job cut off keeps its failures from the recording, and never a browser’s profile', async () => {
		const dir = join(root, 'cut-off');
		film(join(dir, 'film.raw.mkv'));
		put(join(dir, 'ctrf.json'), report([{ name: 'a', status: 'failed', duration: 1000, message: 'x', extra: { filmAt: 5000 } }], 'film.mp4'));
		put(join(dir, 'profiles-ab12/chrome-cd34/Default/Cookies'));
		put(join(dir, 'kept/elsewhere/Local State'));
		put(join(dir, 'kept/geckodriver.log'));
		const did = await trim(dir);
		assert.equal(did.profiles, 2);
		assert.deepEqual(readdirSync(dir).sort(), ['ctrf.json', 'films', 'kept']);
		assert.deepEqual(readdirSync(join(dir, 'kept')), ['geckodriver.log']);
		assert.deepEqual(readdirSync(join(dir, 'films')), ['001-a.mp4']);
	});

	test('a recording left as it was is made small as it is cut, an iPad filmed while turned upright, and of a long scenario only the end', async () => {
		const dir = join(root, 'recorded');
		mkdirSync(dir, { recursive: true });
		filmed(400, '-vf', 'scale=200:320', join(dir, 'film.mp4.landscape.raw.mp4'));
		put(join(dir, 'film.vtt'));
		put(
			join(dir, 'ctrf.json'),
			report(
				[
					{ name: 'short', status: 'failed', duration: 3000, message: 'x', extra: { filmAt: 40_000 } },
					{ name: 'long', status: 'failed', duration: 340_000, message: 'x', extra: { filmAt: 50_000, notes: [] } }
				],
				'film.mp4'
			)
		);
		await trim(dir);
		assert.deepEqual(readdirSync(dir).sort(), ['ctrf.json', 'films']);
		const [short, long] = read(join(dir, 'ctrf.json')).results.tests;
		const said = spawnSync(ffmpegPath(), ['-i', join(dir, 'films/001-short.mp4')], { encoding: 'utf8' }).stderr;
		assert.match(said, /Video: h264.* 320x200\b/);
		assert.ok(Math.abs(seconds(join(dir, 'films/001-short.mp4')) - 10) < 1);
		assert.equal(extra(short).filmAt, 2000);
		assert.ok(Math.abs(seconds(join(dir, 'films/002-long.mp4')) - 300) < 2);
		assert.equal(extra(long).filmAt, 0);
		assert.deepEqual(extra(long).notes, ['Its film is its last 5 minutes']);
	});

	test('a recording without frames while the screen stood still gives whole clips all the same', async () => {
		const dir = join(root, 'still');
		mkdirSync(dir, { recursive: true });
		// simctl writes a frame only when the screen changes: none here from 20 to 100 s.
		filmed(140, '-vf', "select='lt(t,20)+gte(t,100)'", '-fps_mode', 'vfr', join(dir, 'film.mp4.raw.mp4'));
		const at = (name: string, filmAt: number, duration: number) => ({ name, status: 'failed', duration, message: 'x', extra: { filmAt, notes: [] } });
		put(join(dir, 'ctrf.json'), report([at('still', 40_000, 20_000), at('still then moving', 87_000, 23_000), at('moving then still', 12_000, 33_000)], 'film.mp4'));
		await trim(dir);
		for (const [clip, length] of [['001-still', 27], ['002-still-then-moving', 30], ['003-moving-then-still', 40]] as const)
			assert.ok(Math.abs(seconds(join(dir, `films/${clip}.mp4`)) - length) < 1, `${clip}: ${seconds(join(dir, `films/${clip}.mp4`))} s`);
	});

	test('a long scenario whose recording broke off keeps the end of what was filmed', async () => {
		const dir = join(root, 'long-broken-off');
		mkdirSync(dir, { recursive: true });
		filmed(400, join(dir, 'film.mp4.raw.mp4'));
		put(join(dir, 'ctrf.json'), report([{ name: 'a', status: 'failed', duration: 1_800_000, message: 'x', extra: { filmAt: 20_000, notes: [] } }], 'film.mp4'));
		await trim(dir);
		assert.ok(Math.abs(seconds(join(dir, 'films/001-a.mp4')) - 300) < 2);
		assert.deepEqual(extra(read(join(dir, 'ctrf.json')).results.tests[0]).notes, ['Its film is its last 5 minutes']);
	});

	test('with no time left to make a recording small its stretches are copied', async () => {
		const dir = join(root, 'late');
		mkdirSync(dir, { recursive: true });
		filmed(60, '-vf', 'scale=200:320', join(dir, 'film.mp4.landscape.raw.mp4'));
		put(join(dir, 'ctrf.json'), report([{ name: 'a', status: 'failed', duration: 3000, message: 'x', extra: { filmAt: 40_000 } }], 'film.mp4'));
		await trim(dir, { small: 0 });
		const said = spawnSync(ffmpegPath(), ['-i', join(dir, 'films/001-a.mp4')], { encoding: 'utf8' }).stderr;
		assert.match(said, /Video: h264.* 200x320\b/);
	});

	test('a small film broken off beside its recording is not taken for the film', async () => {
		const dir = join(root, 'half-made');
		const failed = { name: 'a', status: 'failed', duration: 1000, message: 'x', extra: { filmAt: 5000 } };
		for (const [n, tests] of [['failed', [failed]], ['none', []]] as const) {
			put(join(dir, n, 'film.raw.mkv'), brokenOff);
			put(join(dir, n, 'film.mp4'), Buffer.alloc(5000));
			put(join(dir, n, 'ctrf.json'), report([...tests], 'film.mp4', false));
		}
		await trim(dir);
		assert.deepEqual(readdirSync(join(dir, 'failed/films')).sort(), ['001-a.mp4', 'the-end.mp4']);
		assert.deepEqual(readdirSync(join(dir, 'none/films')), ['the-end.mp4']);
		assert.ok(seconds(join(dir, 'failed/films/001-a.mp4')) >= 7);
	});

	test('a film that cannot be cut says why in ffmpeg’s words, without the runner’s paths', async () => {
		const dir = join(root, 'broken');
		put(join(dir, 'film.mp4'), Buffer.alloc(5000));
		put(join(dir, 'ctrf.json'), report([{ name: 'a', status: 'failed', duration: 1000, message: 'x', extra: { filmAt: 5000 } }], 'film.mp4'));
		await trim(dir);
		const [note] = extra(read(join(dir, 'ctrf.json')).results.tests[0]).notes!;
		assert.match(note, /^No film: ffmpeg: ./);
		assert.ok(!note.includes('broken') && !note.includes('loglevel'), note);
	});

	test('a run that did not end keeps its film’s last minutes, for the scenario no report has', async () => {
		const dir = join(root, 'unended');
		const passed = { name: 'a', status: 'passed', duration: 1000, extra: { filmAt: 5000 } };
		for (const n of ['one', 'none', 'half']) put(join(dir, n, 'film.raw.mkv'), brokenOff);
		film(join(dir, 'lost/film.mp4'), 30);
		put(join(dir, 'one/ctrf.json'), report([passed], 'film.mp4', false));
		put(join(dir, 'none/ctrf.json'), report([], 'film.mp4', false));
		put(join(dir, 'half/ctrf.json'), '{ "results": ');
		put(join(dir, 'phone/ctrf.json'), report([{ ...passed, extra: { film: 'films/001-a.mp4', filmAt: 0 } }], undefined, false));
		for (const n of [1, 2]) put(join(dir, `phone/films/00${n}-a.mp4`), Buffer.alloc(5000));
		utimesSync(join(dir, 'phone/films/001-a.mp4'), 1, 1);
		await trim(dir);
		for (const n of ['one', 'none', 'half', 'lost']) {
			assert.deepEqual(readdirSync(join(dir, n)).filter((f) => f !== 'ctrf.json'), ['films'], n);
			assert.deepEqual(readdirSync(join(dir, n, 'films')), ['the-end.mp4'], n);
		}
		const length = seconds(join(dir, 'one/films/the-end.mp4'));
		assert.ok(length >= 170 && length <= 230, `${length} s`);
		const { environment, errors, tests } = read(join(dir, 'one/ctrf.json')).results;
		assert.equal(environment.extra.film, 'films/the-end.mp4');
		assert.match(errors![0].message, /did not end/);
		assert.equal(extra(tests[0]).filmAt, undefined, 'the scenario that passed is not in it');
		assert.deepEqual(readdirSync(join(dir, 'phone/films')), ['002-a.mp4']);
		assert.equal(read(join(dir, 'phone/ctrf.json')).results.environment.extra.film, 'films/002-a.mp4');
	});
});
