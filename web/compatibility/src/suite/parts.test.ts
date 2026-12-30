// A target run as several jobs (config/parts.ts) still runs all it ran as one.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { imageChromeBelow } from '../config/android.ts';
import { targets } from '../config/matrix.ts';
import { whole, wholes } from '../config/parts.ts';
import { smallSet } from '../config/selection.ts';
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

	test('every Android target that runs the whole suite has two parts, Chrome on Android 9 three, and Firefox on Windows for ARM two', () => {
		const ninth = targets.filter((t) => t.kind === 'android' && t.api === '28' && t.browser === 'chrome' && !imageChromeBelow(t));
		assert.ok(ninth.length >= 3, 'no Chrome on Android 9 in parts');
		for (const t of targets) {
			if (t.kind === 'android') assert.equal(t.part?.of, imageChromeBelow(t) ? undefined : ninth.includes(t) ? 3 : 2, t.id);
			else if (t.kind !== 'ios') assert.equal(t.part?.of, /^windows-11-arm-firefox/.test(t.id) ? 2 : undefined, t.id);
			if (!t.part) continue;
			const parts = targets.filter((o) => whole(o) === whole(t));
			assert.deepEqual(parts.map((p) => p.part), parts.map((_, i) => ({ index: i + 1, of: parts.length })), t.id);
			const settings = ({ id: _, part: __, ...rest }: (typeof parts)[number]) => rest;
			for (const p of parts) assert.deepEqual(settings(p), settings(t), t.id);
		}
	});
});

describe('the small set’s choice of scenarios (config/selection.ts)', () => {
	/** By id: every job of the small set, and every target of it whole, as listed.ts lists them. */
	let small: Record<string, string[]>;
	let full: Record<string, string[]>;
	before(() => {
		const run = (set?: string) => {
			const env: NodeJS.ProcessEnv = { ...process.env, ...(set ? { MYBICOCCA_LISTED_SET: set } : {}) };
			delete env.MYBICOCCA_ONLY;
			const { status, stdout, stderr } = spawnSync(process.execPath, [fileURLToPath(new URL('./fixtures/listed.ts', import.meta.url))], { env, encoding: 'utf8', maxBuffer: 2 ** 28 });
			assert.equal(status, 0, stderr);
			return JSON.parse(stdout) as Record<string, string[]>;
		};
		small = run('small');
		full = run();
	});
	const NOT = 'not chosen: ';

	test('a target with a choice runs its chosen scenarios once, between its parts, and says each other one as not chosen once', () => {
		const chosen = Object.entries(small).filter(([id, names]) => !/-part\d+$/.test(id) && names.some((n) => n.startsWith(NOT)));
		assert.ok(chosen.length >= 3, 'the phones and tablets of the small set');
		for (const [id, names] of chosen) {
			const all = full[id];
			assert.ok(all, `${id} in the full matrix`);
			// Whole, it is the full target's scenarios, each either run or said not chosen, none lost, none twice.
			assert.deepEqual(names.map((n) => n.replace(NOT, '')).sort(), [...all].sort(), id);
			assert.ok(names.filter((n) => !n.startsWith(NOT)).length < all.length / 2, `${id}: a choice, not nearly all`);
			const jobs = Object.keys(small).filter((job) => job.replace(/-part\d+$/, '') === id && job !== id);
			if (!jobs.length) continue;
			const run = jobs.flatMap((job) => small[job].filter((n) => !n.startsWith(NOT) && !EACH.includes(n)));
			assert.deepEqual([...run].sort(), names.filter((n) => !n.startsWith(NOT) && !EACH.includes(n)).sort(), `${id}: the chosen ones dealt out`);
			// Not chosen: said in the first part alone.
			for (const job of jobs) assert.equal(small[job].some((n) => n.startsWith(NOT)), job.endsWith('-part1'), job);
		}
	});

	test('each kind of scenario a choice names is a scenario of its target: a renamed one is no longer lost unseen', () => {
		// "reduced motion: flows" became two scenarios (flows-in-two-2), and the small set's choice took neither.
		for (const [id, chosen] of Object.entries(smallSet('2027-01-01'))) {
			if (!chosen.only) continue;
			const names = full[id];
			assert.ok(names, `${id} in the full matrix`);
			const kinds = /^\^\((.*)\)$/.exec(chosen.only)?.[1]?.split(/\|(?![^(]*\))/) ?? [];
			assert.ok(kinds.length > 1, `${id}: its choice as kinds of scenario, ^(a|b|...)`);
			for (const kind of kinds) assert.ok(names.some((n) => new RegExp(`^(${kind})`).test(n)), `${id}: "${kind}" names no scenario of it`);
		}
	});

	test('starting the browser runs on every job, chosen or not, and a desktop of the small set says nothing not chosen', () => {
		for (const [id, names] of Object.entries(small)) {
			assert.equal(names[0], EACH[0], id);
			if (/^(ubuntu|macos|windows|chrome-|firefox-|widths-)/.test(id)) assert.ok(!names.some((n) => n.startsWith(NOT)), id);
		}
	});
});
