import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { collect } from './load.ts';
import { restored } from './pixels.ts';
import { keys } from './store.ts';
import { type Appearance, appearance, approval, byPage, carryApprovals, compare, difference, expand, pageMarker, pageOf, pictures, readApprovals, restMarker, runMarker, writeManifest } from './visual.ts';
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
const fixtures = fileURLToPath(new URL('./fixtures/reports', import.meta.url));
const copy = () => {
	const root = mkdtempSync(join(tmpdir(), 'visual-'));
	cpSync(fixtures, root, { recursive: true });
	return root;
};
const HOME = 'ubuntu-24.04-chrome/run/home-1280x800.png';
const HOME_PATH = 'report-ubuntu-24.04-chrome/run/pictures/home-1280x800.png';

describe('restored after turning (pixelmatch)', () => {
	test('the same page is restored, a changed one is not, another size is not', () => {
		assert.equal(restored(png(50, 50), png(50, 50)).same, true);
		const changed = restored(png(50, 50), png(50, 50, 50));
		assert.equal(changed.same, false);
		assert.equal(changed.share, 50 / 2500);
		assert.deepEqual(restored(png(50, 50), png(40, 50)), { same: false, share: 1, otherSize: true });
	});
});

describe('the comparison with main (image-comparison-core)', () => {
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

describe('approving changed pages', () => {
	const seenWith = (root: string, run = '20/1'): Appearance => {
		const found = pictures(root, collect(root)).find((p) => p.key === HOME)!;
		return { run, head: 'h', compared: 2, unmatched: 0, pages: [{ page: 'home', worst: 0.04, targets: 1, pictures: [{ key: HOME, hash: found.hash, path: HOME_PATH, share: 0.04, otherSize: false }] }] };
	};
	const comment = (run: string, ticks: Record<string, boolean>) =>
		['x', ...Object.entries(ticks).map(([page, t]) => `- [${t ? 'x' : ' '}] **${page}** · 1 picture ${pageMarker(page)}`), runMarker(run, 'h', Object.keys(ticks).length)].join('\n');

	test('reads the pages a comment lists, which are ticked, and its run', () => {
		const read = readApprovals(comment('9/2', { 'a b': true, grades: false }));
		assert.deepEqual(read.listed, [{ page: 'a b', ticked: true }, { page: 'grades', ticked: false }]);
		assert.deepEqual([...read.ticked], ['a b']);
		assert.equal(read.run, '9/2');
		assert.equal(read.total, 2);
	});

	test('records a page newly ticked with the pictures its comment showed, and keeps it while they look the same', async () => {
		const root = copy();
		try {
			const s3 = mockedS3();
			const seen = seenWith(root);
			// Run 19 showed the same home picture; its comment was ticked.
			s3.put(`${keys.runs}/19/1/visual.json`, JSON.stringify({ ...seen, run: '19/1' }));
			s3.put(`${keys.runs}/19/1/${HOME_PATH}`, readFileSync(join(root, HOME_PATH)));
			const result = await carryApprovals({ root, store: s3.store, pr: 7, seen, comment: comment('19/1', { home: true }), now: 1 });
			assert.deepEqual([...result.approved], ['home']);
			const stored = JSON.parse(s3.objects.get(keys.approvals(7))!.body.toString());
			const picture = stored.pages.home.pictures[HOME];
			assert.equal(stored.pages.home.run, '19/1');
			assert.ok(s3.objects.has(picture.object), 'the approved picture is kept');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('keeps a tick for pictures within the threshold of the approved ones, and clears it beyond', async () => {
		const root = copy();
		try {
			const s3 = mockedS3();
			const approvedPicture = (bytes: Buffer) => {
				s3.put('approved.png', bytes);
				s3.put(keys.approvals(7), JSON.stringify({ version: 1, pages: { home: { run: '19/1', at: 1, pictures: { [HOME]: { hash: 'other', object: 'approved.png' } } } } }));
			};
			// The same pixels written with other bytes (another hash): compared by pixels, it is the same.
			const current = PNG.sync.read(readFileSync(join(root, HOME_PATH)));
			approvedPicture(PNG.sync.write(current, { deflateLevel: 1 }));
			const same = await carryApprovals({ root, store: s3.store, pr: 7, seen: seenWith(root), comment: comment('19/1', { home: true }) });
			assert.deepEqual([...same.approved], ['home'], 'other bytes, same pixels');
			approvedPicture(png(20, 20));
			const changed = await carryApprovals({ root, store: s3.store, pr: 7, seen: seenWith(root), comment: comment('19/1', { home: true }) });
			assert.equal(changed.approved.size, 0);
			assert.match(changed.notes[0], /home looks different from what was approved/);
			assert.deepEqual(JSON.parse(s3.objects.get(keys.approvals(7))!.body.toString()).pages, {});
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('clears the approval of a page unticked, and of a page whose shown pictures are gone', async () => {
		const root = copy();
		try {
			const s3 = mockedS3();
			s3.put(keys.approvals(7), JSON.stringify({ version: 1, pages: { home: { run: '19/1', at: 1, pictures: {} } } }));
			const unticked = await carryApprovals({ root, store: s3.store, pr: 7, seen: seenWith(root), comment: comment('19/1', { home: false }) });
			assert.equal(unticked.approved.size, 0);
			const gone = await carryApprovals({ root, store: s3.store, pr: 7, seen: seenWith(root), comment: comment('18/1', { home: true }) });
			assert.equal(gone.approved.size, 0);
			assert.match(gone.notes[0], /are gone/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('the gate’s verdict fails closed', () => {
		const seen: Appearance = { run: '9/1', compared: 2, unmatched: 0, pages: [{ page: 'home', worst: 0.1, targets: 1, pictures: [] }] };
		assert.equal(approval(undefined, undefined).ok, false);
		assert.equal(approval({ ...seen, pages: [], error: 'the comparison failed: R2 answered 500' }, undefined).message, 'the comparison failed: R2 answered 500');
		assert.equal(approval({ ...seen, pages: [], skipped: 'R2 is not configured' }, undefined).ok, true);
		assert.equal(approval({ ...seen, pages: [] }, undefined).ok, true);
		assert.equal(approval(seen, undefined).ok, false);
		assert.equal(approval(seen, comment('8/1', { home: true })).ok, false, 'a comment of another run');
		assert.equal(approval(seen, comment('9/1', { home: false })).ok, false);
		assert.equal(approval(seen, comment('9/1', { home: true })).ok, true);
	});
});


describe('approvals beyond what the comment lists', () => {
	const pages = (names: string[]): Appearance['pages'] => names.map((page) => ({ page, worst: 0.1, targets: 1, pictures: [] }));
	const names = Array.from({ length: 10 }, (_, i) => `p${i}`);

	test('the rest checkbox approves exactly the pages from its place on, if their count and hash match', () => {
		const body = (ticked: boolean, from = 3, rest = names.slice(3)) =>
			[...names.slice(0, from).map((p) => `- [x] ${p} ${pageMarker(p)}`), `- [${ticked ? 'x' : ' '}] **Approve the ${rest.length} further pages** ${restMarker(from, rest)}`, runMarker('9/1', 'h', 10)].join('\n');
		const seen: Appearance = { run: '9/1', compared: 10, unmatched: 0, pages: pages(names) };
		assert.equal(approval(seen, body(true)).ok, true);
		assert.equal(approval(seen, body(false)).ok, false);
		assert.equal(approval(seen, body(true, 3, ['other', ...names.slice(4)])).ok, false, 'another list of pages');
		assert.equal(approval({ ...seen, pages: pages([...names, 'p10']) }, body(true)).ok, false, 'a page the rest did not cover');
		const { listed, ticked } = expand(readApprovals(body(true)), names);
		assert.equal(listed.size, 10);
		assert.equal(ticked.size, 10);
	});

	test('keeps the approvals of pages the comment did not list', async () => {
		const root = mkdtempSync(join(tmpdir(), 'unlisted-'));
		try {
			const s3 = mockedS3();
			s3.put(keys.approvals(7), JSON.stringify({ version: 1, pages: { home: { run: '1/1', at: 1, pictures: {} }, grades: { run: '1/1', at: 1, pictures: {} } } }));
			const body = [`- [ ] home ${pageMarker('home')}`, runMarker('2/1', 'h', 1)].join('\n');
			await carryApprovals({ root, store: s3.store, pr: 7, seen: { compared: 0, unmatched: 0, pages: [] }, comment: body });
			assert.deepEqual(Object.keys(JSON.parse(s3.objects.get(keys.approvals(7))!.body.toString()).pages), ['grades']);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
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
		const always = { get: s3.store.get.bind(s3.store), put: async (k: string, body: string | Buffer, o?: object) => (s3.raceOn.add(k), s3.store.put(k, body, o)) };
		await assert.rejects(writeManifest(always, { sha: 'm1', run: '3' }, ['c.png'], 2), /changed meanwhile/);
	});
});
