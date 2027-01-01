// A target run as several jobs (config/parts.ts) still runs all it ran as one.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { imageChromeBelow } from '../config/android.ts';
import { targets } from '../config/matrix.ts';
import { whole, wholes } from '../config/parts.ts';
import { emptyLast } from './areas/states.ts';

/** They ask about the job's own machine (`eachPart`), as the start itself does. */
const EACH = ['the browser starts', 'the policies took effect', 'the browser reads its flags', "the screen's colour scheme reaches the page", 'no window besides the page'];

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

	test('"fixture empty" runs last with Chrome on Android 9, and where it was everywhere else', () => {
		const android = (t: (typeof targets)[number]) => (t.kind === 'android' && !imageChromeBelow(t) ? t : undefined);
		const nine = targets.filter((t) => android(t)?.api === '28' && t.browser === 'chrome');
		const others = targets.filter((t) => (android(t)?.api === '28' && t.browser === 'firefox') || (android(t)?.api === '29' && t.browser === 'chrome'));
		assert.ok(nine.length && others.length);
		for (const t of nine) assert.ok(emptyLast(t), t.id);
		for (const t of others) assert.ok(!emptyLast(t), t.id);
		// Whole, and in parts the last part's: the last scenario of the target.
		for (const id of wholes(nine)) assert.equal(listed[id].at(-1), 'fixture empty', id);
		for (const t of nine) {
			const lastPart = !t.part || t.part.index === t.part.of;
			assert.equal(listed[t.id].includes('fixture empty'), lastPart, t.id);
			if (lastPart) assert.equal(listed[t.id].at(-1), 'fixture empty', t.id);
		}
		// Elsewhere it stays where it was, right before the other fixtures.
		for (const id of wholes(others)) {
			const names = listed[id];
			assert.equal(names[names.indexOf('fixture empty') + 1], 'fixture huge', id);
		}
		// Moved, nothing else changed: the same scenarios, the others in the same order as Firefox's on Android 9.
		const firefox = wholes(others).find((id) => id.startsWith('android-28-'));
		if (firefox) {
			const nineWhole = listed[wholes(nine)[0]];
			const common = (names: string[]) => names.filter((n) => n !== 'fixture empty' && listed[firefox].includes(n) && nineWhole.includes(n));
			assert.deepEqual(common(nineWhole), common(listed[firefox]));
		}
	});

	test('the lists are the real ones: hundreds of scenarios, and none for what is not tested', () => {
		assert.ok(listed['android-29-tablet-chrome-2'].length > 800);
		assert.ok(listed['android-29-tablet-chrome-2'].includes('interrupted network'));
		assert.ok(listed['android-28-phone-chrome-image-1'].length < 10);
	});

	test('every Android target that runs the whole suite has two parts, Chrome on Android 9 three, Firefox on the tablets of Android 12 and 12L three, the larger of 12L five, and Firefox on Windows for ARM two', () => {
		const ninth = targets.filter((t) => t.kind === 'android' && t.api === '28' && t.browser === 'chrome' && !imageChromeBelow(t));
		assert.ok(ninth.length >= 3, 'no Chrome on Android 9 in parts');
		const twelfth: Record<string, number> = { 'android-31-tablet-firefox-1': 3, 'android-31-tablet-firefox-2': 3, 'android-32-tablet-firefox-1': 3, 'android-32-tablet-firefox-2': 5 };
		for (const id of Object.keys(twelfth)) assert.ok(wholes(targets).includes(id), id);
		for (const t of targets) {
			if (t.kind === 'android') assert.equal(t.part?.of, imageChromeBelow(t) ? undefined : ninth.includes(t) ? 3 : (twelfth[whole(t)] ?? 2), t.id);
			else if (t.kind !== 'ios') assert.equal(t.part?.of, /^windows-11-arm-firefox/.test(t.id) ? 2 : undefined, t.id);
			if (!t.part) continue;
			const parts = targets.filter((o) => whole(o) === whole(t));
			assert.deepEqual(parts.map((p) => p.part), parts.map((_, i) => ({ index: i + 1, of: parts.length })), t.id);
			const settings = ({ id: _, part: __, ...rest }: (typeof parts)[number]) => rest;
			for (const p of parts) assert.deepEqual(settings(p), settings(t), t.id);
		}
	});
});
