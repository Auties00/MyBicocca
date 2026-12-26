// A target run as several jobs (config/parts.ts) still runs all it ran as one.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { imageChromeBelow } from '../config/android.ts';
import { targets } from '../config/matrix.ts';
import { whole, wholes } from '../config/parts.ts';

/** They ask about the job's own machine (`eachPart`), as the start itself does. */
const EACH = ['the browser starts', 'the policies took effect', 'the browser reads its flags', 'no window besides the page'];

describe('targets run in parts', () => {
	/** By id: every job of the matrix, and every target whole. */
	let listed: Record<string, string[]>;
	before(() => {
		const env = { ...process.env };
		delete env.MYBICOCCA_ONLY;
		const { status, stdout, stderr } = spawnSync(process.execPath, [fileURLToPath(new URL('./fixtures/listed.ts', import.meta.url))], { env, encoding: 'utf8', maxBuffer: 2 ** 28 });
		assert.equal(status, 0, stderr);
		listed = JSON.parse(stdout);
	});

	test('of every target each scenario is in exactly one part, in the order it has in one job', () => {
		for (const id of wholes(targets)) {
			const all = listed[id];
			assert.equal(new Set(all).size, all.length, `${id}: a name twice`);
			assert.equal(all[0], EACH[0], id);
			const jobs = targets.filter((t) => whole(t) === id).map((t) => listed[t.id]);
			const own = (names: string[]) => (jobs.length > 1 ? names.filter((name) => !EACH.includes(name)) : names);
			const dealt = jobs.flatMap(own);
			assert.equal(dealt.length, own(all).length, id);
			assert.deepEqual([...dealt].sort(), [...own(all)].sort(), id);
			for (const names of jobs) {
				assert.deepEqual(names, all.filter((name) => names.includes(name)), id);
				if (jobs.length > 1) assert.deepEqual(EACH.filter((name) => all.includes(name) && !names.includes(name)), [], id);
			}
			const sizes = jobs.map((names) => names.length);
			assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `${id}: ${sizes}`);
		}
	});

	test('the lists are the real ones: hundreds of scenarios, and none for what is not tested', () => {
		assert.ok(listed['android-29-tablet-chrome-2'].length > 800);
		assert.ok(listed['android-29-tablet-chrome-2'].includes('interrupted network'));
		assert.ok(listed['android-28-phone-chrome-image-1'].length < 10);
	});

	test('every Android target that runs the whole suite has two parts, and Firefox on Windows for ARM', () => {
		for (const t of targets) {
			if (t.kind === 'android') assert.equal(t.part?.of, imageChromeBelow(t) ? undefined : 2, t.id);
			else if (t.kind !== 'ios') assert.equal(t.part?.of, /^windows-11-arm-firefox/.test(t.id) ? 2 : undefined, t.id);
			if (!t.part) continue;
			const parts = targets.filter((o) => whole(o) === whole(t));
			assert.deepEqual(parts.map((p) => p.part), parts.map((_, i) => ({ index: i + 1, of: parts.length })), t.id);
			const settings = ({ id: _, part: __, ...rest }: (typeof parts)[number]) => rest;
			for (const p of parts) assert.deepEqual(settings(p), settings(t), t.id);
		}
	});
});
