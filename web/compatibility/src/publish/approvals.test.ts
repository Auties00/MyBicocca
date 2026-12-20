import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import type { Appearance } from './appearance.ts';
import { approval, carryApprovals, expand, pageMarker, readApprovals, restMarker, runMarker } from './approvals.ts';
import { collect } from './load.ts';
import { keys } from './store.ts';
import { pictures } from './visual.ts';
import { mockedS3 } from './fixtures/mocks.ts';

const png = (width: number, height: number) => {
	const p = new PNG({ width, height });
	p.data.fill(255);
	return PNG.sync.write(p);
};
const fixtures = fileURLToPath(new URL('./fixtures/run', import.meta.url));
const copy = () => {
	const root = mkdtempSync(join(tmpdir(), 'approvals-'));
	cpSync(fixtures, root, { recursive: true });
	return root;
};
const HOME = 'ubuntu-24.04-chrome/run/home-1280x800.png';
const HOME_PATH = 'report-ubuntu-24.04-chrome/run/pictures/home-1280x800.png';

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
