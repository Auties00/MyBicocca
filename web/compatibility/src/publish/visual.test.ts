import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { collect } from './load.ts';
import { keys } from './store.ts';
import { appearance, byPage, compare, difference, pageOf, pictures, writeManifest } from './visual.ts';
import { mockedS3 } from './fixtures/mocks.ts';

const png = (width: number, height: number, mark = 0) => {
	const p = new PNG({ width, height });
	p.data.fill(255);
	for (let i = 0; i < mark; i++) {
		p.data[4 * i] = 0;
		p.data[4 * i + 1] = 0;
	}
	return PNG.sync.write(p);
};
const fixtures = fileURLToPath(new URL('./fixtures/run', import.meta.url));
const copy = () => {
	const root = mkdtempSync(join(tmpdir(), 'visual-'));
	cpSync(fixtures, root, { recursive: true });
	return root;
};
const HOME = 'ubuntu-24.04-chrome/run/home-1280x800.png';

describe('the comparison with main', () => {
	test('measures the share of pixels that differ', async () => {
		assert.equal((await difference(png(20, 20), png(20, 20))).share, 0);
		assert.equal((await difference(png(20, 20), png(20, 20, 20))).share, 20 / 400);
		assert.equal((await difference(png(20, 20), png(10, 20))).otherSize, true);
	});

	test('names each picture’s page without its size, and groups pages across targets and sizes', () => {
		assert.equal(pageOf('t/run/grades-1280x800.png'), 'grades');
		assert.equal(pageOf('t/run/services_deadlines-390.png'), 'services_deadlines');
		const c = (key: string, share: number) => ({ key, hash: 'h', path: key, share, otherSize: false });
		const pages = byPage([c('a/run/home-320x568.png', 0.01), c('b/run/home-1280x800.png', 0.2), c('a/run/grades-320x568.png', 0.05)]);
		assert.deepEqual(pages.map((p) => [p.page, p.pictures.length, p.targets, p.worst]), [['home', 2, 2, 0.2], ['grades', 1, 1, 0.05]]);
	});

	test('finds the run’s pictures under a stable key, with their hash and page', () => {
		const found = pictures(fixtures, collect(fixtures));
		assert.deepEqual(found.map((p) => [p.key, p.page]), [['ubuntu-24.04-chrome/run/grades-1280x800.png', 'grades'], [HOME, 'home']]);
		assert.ok(found.every((p) => /^[0-9a-f]{16}$/.test(p.hash)));
	});

	test('keeps what changed, by page, writes its diff, and counts pictures with no baseline', async () => {
		const root = copy();
		try {
			const result = await compare(root, pictures(root, collect(root)), async (key) => (key.includes('home') ? png(20, 20) : undefined), 'abc');
			assert.equal(result.compared, 1);
			assert.equal(result.unmatched, 1);
			assert.deepEqual(result.pages.map((p) => [p.page, p.pictures[0].fresh ?? false]), [['grades', true], ['home', false]], 'a picture with no baseline is a page to approve');
			const home = result.pages[1].pictures[0];
			assert.equal(home.diff, 'visual/ubuntu-24.04-chrome/run/home-1280x800.diff.png');
			assert.ok(existsSync(join(root, home.diff!)));
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('uses the base commit’s manifest, or the latest, with each picture from its own commit', async () => {
		const s3 = mockedS3();
		s3.put(keys.latestBaselines, JSON.stringify({ sha: 'main2' }));
		s3.put(`${keys.baselines('main2')}/manifest.json`, JSON.stringify({ sha: 'main2', pictures: { 'ubuntu-24.04-chrome/run/grades-1280x800.png': 'main1' } }));
		s3.put(`${keys.baselines('main1')}/ubuntu-24.04-chrome/run/grades-1280x800.png`, readFileSync(join(fixtures, 'report-ubuntu-24.04-chrome/run/pictures/grades-1280x800.png')));
		const result = await appearance(fixtures, collect(fixtures), s3.store, 'not-stored');
		assert.equal(result.base, 'main2');
		assert.equal(result.compared, 1);
		assert.equal(result.unmatched, 1);
		assert.deepEqual(result.pages.map((p) => p.page), ['home'], 'home has no baseline: it is new');
		const first = await appearance(fixtures, collect(fixtures), mockedS3().store);
		assert.equal(first.skipped, undefined, 'main with no baselines: every page is new, none is skipped');
		assert.deepEqual(first.pages.map((p) => p.page).sort(), ['grades', 'home']);
	});

	test('fails, never skips, when a listed baseline cannot be had', async () => {
		const s3 = mockedS3();
		s3.put(keys.latestBaselines, JSON.stringify({ sha: 'main2' }));
		s3.put(`${keys.baselines('main2')}/manifest.json`, JSON.stringify({ sha: 'main2', pictures: { [HOME]: 'main2' } }));
		await assert.rejects(appearance(fixtures, collect(fixtures), s3.store), /listed but missing/);
	});
});

describe('a main re-run', () => {
	test('extends the commit’s manifest, re-reading and merging when another write won', async () => {
		const s3 = mockedS3();
		const key = `${keys.baselines('m1')}/manifest.json`;
		s3.put(key, JSON.stringify({ sha: 'm1', pictures: { 'a/run/x.png': 'm1' } }));
		s3.raceOn.add(key);
		const manifest = await writeManifest(s3.store, { sha: 'm1', run: '2' }, ['b/run/y.png']);
		assert.deepEqual(manifest.pictures, { 'a/run/x.png': 'm1', 'b/run/y.png': 'm1' });
		const puts = s3.sent.filter((s) => s.command === 'PutObjectCommand' && s.input.Key === key);
		assert.equal(puts.length, 2, 'the lost write is tried again, never swallowed');
		assert.ok(puts.every((p) => p.input.IfMatch));
	});
});
