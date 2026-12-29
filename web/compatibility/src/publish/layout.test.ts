// publish against the layout the suite writes: reports/report-<id>/<id>/ctrf.json, Android's
// screen-N folders, and pictures/<page>-<w>x<h>.png next to each ctrf.json.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { type Links, renderComment } from './comment.ts';
import { Jobs, Matrix, collect, readJson } from './load.ts';
import { compare, pageOf, pictures } from './visual.ts';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { PNG } from 'pngjs';

const root = fileURLToPath(new URL('./fixtures/layout/artifacts', import.meta.url));
const targets = readJson(join(root, 'matrix.json'), Matrix, 'matrix');
const jobs = collect(root, { jobs: readJson(join(root, 'jobs.json'), Jobs, 'jobs'), matrix: targets });
const links: Links = { file: (p) => `https://r2.example/run/${p}`, summary: (j) => `https://github.com/o/r/actions/runs/9#summary-${j.job?.id}`, report: 'https://r2.example/run/index.html' };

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

	test('keys each picture by target, configuration folder and file, and names its page', () => {
		const found = pictures(root, jobs);
		assert.deepEqual(
			found.map((p) => [p.key, p.page, p.path]),
			[
				['ubuntu-24.04-firefox/ubuntu-24.04-firefox/grades-390x844.png', 'grades', 'report-ubuntu-24.04-firefox/ubuntu-24.04-firefox/pictures/grades-390x844.png'],
				['ubuntu-24.04-firefox/ubuntu-24.04-firefox/home-1280x800.png', 'home', 'report-ubuntu-24.04-firefox/ubuntu-24.04-firefox/pictures/home-1280x800.png'],
				['android-36-chrome-phone/android-36-chrome-phone/screen-1/home-412x915.png', 'home', 'report-android-36-chrome-phone/android-36-chrome-phone/screen-1/pictures/home-412x915.png'],
				['android-36-chrome-phone/android-36-chrome-phone/screen-2/home-412x915.png', 'home', 'report-android-36-chrome-phone/android-36-chrome-phone/screen-2/pictures/home-412x915.png']
			]
		);
		assert.equal(new Set(found.map((p) => p.key)).size, found.length, 'each Android screen keeps its own key');
		assert.equal(pageOf('a/b/screen-2/services_deadlines-412x915.png'), 'services_deadlines');
	});

	test('groups a page across targets and screens, and writes the comment from it', async () => {
		const dir = mkdtempSync(join(tmpdir(), 'layout-'));
		try {
			cpSync(root, dir, { recursive: true });
			const blank = new PNG({ width: 20, height: 20 });
			blank.data.fill(255);
			const dark = new PNG({ width: 20, height: 20 });
			dark.data.fill(0);
			// Main's home page was drawn differently everywhere; its grades page was blank.
			const seen = await compare(dir, pictures(dir, jobs), async (key) => PNG.sync.write(pageOf(key) === 'home' ? dark : blank), 'main1');
			assert.deepEqual(seen.pages.map((p) => [p.page, p.pictures.length, p.targets]), [['home', 3, 2], ['grades', 1, 1]]);
			const text = renderComment({ jobs, sha: 'abc1234', links, today: '2026-12-20', appearance: { ...seen, run: '9/1' } });
			assert.match(text, /<b>Linux<\/b>/);
			assert.match(text, /<b>Android phones<\/b>/);
			assert.match(text, /Pixel 8 · Android 16 \(API 36\) · text 130%, dark/);
			assert.match(text, /\[film at 1:04\]\(https:\/\/r2.example\/run\/report-ubuntu-24.04-firefox\/ubuntu-24.04-firefox\/film.mp4#t=62\)/);
			assert.match(text, /- \[ \] \*\*grades\*\* · 1 picture on 1 target/);
			assert.match(text, /- \[ \] \*\*home\*\* · 3 pictures on 2 targets/);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
