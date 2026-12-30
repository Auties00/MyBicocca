// publish against the layout the suite writes: reports/report-<id>/<id>/ctrf.json, Android's
// screen-N folders, and a film next to each ctrf.json.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Jobs, Matrix, collect, readJson } from './load.ts';
import { buildModel } from './page/model.ts';

const root = fileURLToPath(new URL('./fixtures/layout/artifacts', import.meta.url));
const targets = readJson(join(root, 'matrix.json'), Matrix, 'matrix');
const jobs = collect(root, { jobs: readJson(join(root, 'jobs.json'), Jobs, 'jobs'), matrix: targets });

describe('the suite’s own layout', () => {
	test('reads each configuration where the suite writes it', () => {
		assert.deepEqual(
			jobs.map((j) => [j.id, j.status, j.configurations.map((c) => [c.dir, c.artifact])]),
			[
				['ubuntu-24.04-firefox', 'failed', [['report-ubuntu-24.04-firefox/ubuntu-24.04-firefox', 'report-ubuntu-24.04-firefox']]],
				[
					'android-36-chrome-phone',
					'passed',
					[
						['report-android-36-chrome-phone/android-36-chrome-phone/screen-1', 'report-android-36-chrome-phone'],
						['report-android-36-chrome-phone/android-36-chrome-phone/screen-2', 'report-android-36-chrome-phone']
					]
				]
			]
		);
	});

	test('gives the report page its devices and films, an Android device with each of its screens', () => {
		const { report, details } = buildModel({ jobs, sha: 'abc1234', pr: 7, state: 'done', has: () => true, today: '2026-12-20' });
		assert.deepEqual(report.devices.map((d) => [d.id, d.system]), [['ubuntu-24.04-firefox', 'Linux'], ['android-36-chrome-phone', 'Android phones']]);
		assert.ok(details.get('android-36-chrome-phone')!.configurations.some((c) => /Pixel 8 · Android 16 \(API 36\) · text 130%, dark/.test(c.label)));
		const film = report.problems.flatMap((p) => p.places).find((at) => at.device === 'ubuntu-24.04-firefox' && at.film);
		assert.deepEqual([film?.film, film?.at], ['report-ubuntu-24.04-firefox/ubuntu-24.04-firefox/film.mp4', 62]);
	});
});
