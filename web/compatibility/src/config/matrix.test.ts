import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { ANDROID_LEVELS, ANDROID_TEXT } from './android.ts';
import { below, IOS, IOS_LEFT_OUT, IOS_TEXT, IOS_UNSUPPORTED } from './ios.ts';
import { SWEEP_SHARDS, targets } from './matrix.ts';
import { groupOf, INTERLEAVE, ordered, outputs, plan, readDurations } from './plan.ts';
import { expired, quarantine, quarantined } from './quarantine.ts';
import { GROUPS, MAX_JOBS, RUNNERS, seed, SLOTS } from './runners.ts';
import {
	CheckedTarget,
	ipadWithoutLayouts,
	type Durations,
	type Screen,
	type Target,
	type TargetOf
} from './schema.ts';
import { lowest, old } from './support.ts';

/** Every file a test writes, removed at the end. */
let root: string;
before(() => (root = mkdtempSync(join(tmpdir(), 'matrix-'))));
after(() => rmSync(root, { recursive: true, force: true }));

const of = <K extends Target['kind']>(kind: K) =>
	targets.filter((t): t is TargetOf<K> => t.kind === kind);
const ios = of('ios');
const android = of('android');
const desktop = of('desktop');

test('unique jobs on allowed runners, fewer than GitHub allows in each system\'s matrix', () => {
	assert.equal(new Set(targets.map((t) => t.id)).size, targets.length);
	for (const t of targets) assert.ok(t.runner in RUNNERS, `${t.id}: ${t.runner}`);
	for (const group of GROUPS) {
		const count = targets.filter((t) => RUNNERS[t.runner] === group).length;
		assert.ok(count < MAX_JOBS, `${group}: ${count}`);
	}
});

// ── Quarantine ───────────────────────────────────────────────────────────────────────────────────
const entry = {
	reason: 'The runner image lost its GPU stand-in',
	issue: 'https://github.com/owner/repo/issues/12',
	expires: '2026-12-20'
};

test('a quarantine entry is set on its target, and one naming no target or issue fails', () => {
	const [first, second] = targets;
	const held = quarantined([first, second], { [first.id]: entry });
	assert.deepEqual(held[0].quarantine, entry);
	assert.equal(held[1].quarantine, undefined);
	assert.equal(first.quarantine, quarantine[first.id], 'the list given is not changed');
	assert.throws(() => quarantined([first], { nobody: entry }), /names no target: nobody/);
	assert.throws(
		() => quarantined([first], { [first.id]: { ...entry, issue: 'https://example.com/12' } }),
		/links no GitHub issue/
	);
	assert.throws(() => quarantined([first], { [first.id]: { ...entry, reason: 'flaky' } }));
	assert.throws(() => quarantined([first], { [first.id]: { ...entry, expires: 'soon' } }));
});

test('a quarantine holds through its expiry day and not after', () => {
	assert.equal(expired(entry, '2026-12-19'), false);
	assert.equal(expired(entry, '2026-12-20'), false);
	assert.equal(expired(entry, '2026-12-21'), true);
	assert.equal(expired(entry, '2027-01-01'), true);
});

test("the matrix's own quarantine entries are all on targets", () => {
	assert.doesNotThrow(() => quarantined(targets, quarantine));
	for (const t of targets) assert.equal(t.quarantine, quarantine[t.id], t.id);
});

// ── Platforms ────────────────────────────────────────────────────────────────────────────────────
test('every iOS release has three iPhones and two iPads, one screen each', () => {
	const versions = IOS.map((r) => r.version);
	assert.equal(versions[0], lowest.safari, 'from the oldest supported Safari');
	assert.equal(new Set(versions).size, versions.length, 'each release once');
	versions.slice(1).forEach((v, i) => assert.ok(below(versions[i], v), `${versions[i]} before ${v}`));
	for (const { version } of IOS) {
		const safari = ios.filter((t) => t.version === version && t.browser === 'safari');
		assert.equal(
			safari.filter((t) => t.family === 'phone' && t.device.startsWith('iPhone')).length,
			3
		);
		assert.equal(
			safari.filter((t) => t.family === 'tablet' && t.device.startsWith('iPad')).length,
			2
		);
	}
	for (const t of ios) {
		assert.equal(groupOf(t), 'macos', t.id);
		assert.equal(t.runner === 'xcode-27', parseInt(t.version) >= 27, t.id);
	}
});

test('an iOS release left out comes back only with its note taken out', () => {
	for (const version of Object.keys(IOS_LEFT_OUT)) {
		assert.ok(!IOS.some((r) => r.version === version), `${version} is in IOS and in IOS_LEFT_OUT`);
		assert.deepEqual(
			targets.filter((t) => t.kind === 'ios' && t.version === version).map((t) => t.id),
			[],
			`no ${version} target while IOS_LEFT_OUT says why it is not tested`
		);
	}
});

test('an iOS below the oldest supported Safari is run, for its "unsupported" page', () => {
	assert.ok(below(IOS_UNSUPPORTED, lowest.safari));
	assert.ok(!below(lowest.safari, lowest.safari));
	assert.ok(below('9.3', '15.5'));
	assert.deepEqual(
		ios.filter((t) => below(t.version, lowest.safari)).map((t) => t.version),
		[IOS_UNSUPPORTED]
	);
});

test('Firefox and the in-app views run on iOS', () => {
	for (const browser of ['firefox', 'sfsafariviewcontroller', 'wkwebview'] as const)
		assert.ok(
			ios.some((t) => t.browser === browser),
			browser
		);
	const firefox = ios.filter((t) => t.browser === 'firefox');
	assert.deepEqual(new Set(firefox.map((t) => t.screen.bars)), new Set(['top', 'bottom']));
});

test('Chrome and Firefox run on every Android level and family', () => {
	for (const browser of ['chrome', 'firefox'] as const)
		for (const level of ANDROID_LEVELS) {
			const families = [
				...new Set(android.filter((t) => t.api === level && t.browser === browser && t.chrome !== 'image').map((t) => t.family))
			].sort();
			const expected =
				parseInt(level) >= 34 ? ['foldable', 'phone', 'tablet'] : ['phone', 'tablet'];
			assert.deepEqual(families, expected, `${browser} ${level}`);
		}
	// The image's own Chrome on the oldest level of the matrix.
	assert.deepEqual(
		new Set(android.filter((t) => t.chrome === 'image').map((t) => t.api)),
		new Set([ANDROID_LEVELS[0]])
	);
	assert.equal(
		android.find((t) => t.browser === 'firefox' && t.api === '31')?.browserVersion,
		String(lowest.firefox)
	);
});

test('Opera runs on Android 11, on phones and tablets; Samsung Internet and Edge are not tested', () => {
	const opera = android.filter((t) => t.browser === 'opera');
	for (const t of opera) {
		assert.equal(t.api, '30', t.id);
		assert.equal(t.image, 'google_apis', t.id);
	}
	// Android 11 is below the Pixel Fold's Android 14: no foldable.
	assert.deepEqual(new Set(opera.map((t) => t.family)), new Set(['phone', 'tablet']));
	// Published for ARM only, which no emulator here runs (config/android.ts): no target of either.
	for (const browser of ['samsung', 'edge']) assert.ok(!android.some((t) => (t.browser as string) === browser), browser);
});

test('the in-app views run on Android: Custom Tabs and a pinned WebView', () => {
	assert.ok(android.some((t) => t.browser === 'customtabs' && t.host));
	assert.ok(android.some((t) => t.browser === 'webview' && t.browserVersion));
});

/** An Android job's emulator: its id without the configuration's number. */
const emulatorOf = (id: string) => id.replace(/-\d$/, '');

test('ids name no browser release that changes with the pins', () => {
	for (const t of android) {
		assert.match(t.id, /-[1-3]$/, `${t.id}: the configuration's number`);
		assert.doesNotMatch(emulatorOf(t.id), /-\d+$/, t.id);
	}
});

test('each Android emulator has one to three screens, one job each, derived from its id alone', () => {
	// One configuration per job, numbered from 1 with none missing: a phone and a foldable three, a tablet two.
	const byEmulator = new Map<string, string[]>();
	for (const t of android) {
		assert.equal(t.screens.length, 1, t.id);
		byEmulator.set(emulatorOf(t.id), [...(byEmulator.get(emulatorOf(t.id)) ?? []), t.id]);
	}
	for (const [emulator, ids] of byEmulator) {
		assert.ok(ids.length >= 1 && ids.length <= 3, emulator);
		assert.deepEqual(ids, ids.map((_, i) => `${emulator}-${i + 1}`), emulator);
		// The configurations of one emulator differ, as when one job ran them all.
		const shapes = android.filter((t) => emulatorOf(t.id) === emulator).map((t) => JSON.stringify(t.screens[0]));
		assert.equal(new Set(shapes).size, shapes.length, emulator);
	}
	assert.equal(seed('android-34-phone-chrome'), seed('android-34-phone-chrome'));
	assert.notEqual(seed('android-34-phone-chrome'), seed('android-35-phone-chrome'));
	// Built again in another process, after other modules, the screens are the same.
	const again = spawnSync(
		process.execPath,
		[
			'--input-type=module',
			'-e',
			`const { targets } = await import(${JSON.stringify(new URL('./matrix.ts', import.meta.url).href)});` +
				'console.log(JSON.stringify(targets.filter((t) => t.kind === "android")))'
		],
		{ encoding: 'utf8' }
	);
	assert.equal(again.status, 0, again.stderr);
	assert.deepEqual(JSON.parse(again.stdout), JSON.parse(JSON.stringify(android)));
});

// ── Spread ───────────────────────────────────────────────────────────────────────────────────────
/** Each distinct value of `key` across `screens`. */
const values = <K extends keyof Screen>(screens: Screen[], key: K) =>
	new Set(screens.map((s) => s[key]));

/** Asserts that every value of `a` meets every value of `b` on some screen. */
function pairwise<A, B>(
	what: string,
	screens: readonly { a: A; b: B }[],
	as: readonly A[],
	bs: readonly B[]
) {
	const seen = new Set(screens.map(({ a, b }) => JSON.stringify([a, b])));
	const missing = as.flatMap((a) =>
		bs.filter((b) => !seen.has(JSON.stringify([a, b]))).map((b) => `${a}×${b}`)
	);
	assert.deepEqual(missing, [], what);
}

const androidScreens = android.flatMap((t) => t.screens.map((s) => ({ t, s })));
const iosScreens = ios.map((t) => ({ t, s: t.screen }));
const BARS = ['top', 'bottom'] as const;
const BOOL = [false, true] as const;

test('every bar position, text size, theme, cutout and posture gets the full suite', () => {
	const all = androidScreens.map(({ s }) => s);
	for (const browser of ['chrome', 'firefox'] as const) {
		const phones = android
			.filter((t) => t.browser === browser && t.family === 'phone')
			.flatMap((t) => t.screens);
		for (const bars of BARS) assert.ok(values(phones, 'bars').has(bars), `${browser} ${bars}`);
	}
	for (const browser of ['chrome', 'firefox'] as const) {
		const text = values(
			android.filter((t) => t.browser === browser).flatMap((t) => t.screens),
			'text'
		);
		assert.deepEqual([...text].sort(), [...ANDROID_TEXT].sort(), browser);
	}
	for (const posture of ['closed', 'half', 'open'] as const)
		assert.ok(values(all, 'posture').has(posture), posture);
	assert.ok(all.some((s) => s.displaySize && s.displaySize < 320));
	const iphone = ios.filter((t) => t.family === 'phone' && t.browser === 'safari');
	for (const { version } of IOS) {
		const bars = values(
			iphone.filter((t) => t.version === version).map((t) => t.screen),
			'bars'
		);
		const expected = parseInt(version) >= 26 ? ['bottom', 'compact', 'top'] : ['bottom', 'top'];
		assert.deepEqual([...bars].sort(), expected, version);
	}
	// Separate and compact on every iPad that has the setting; none chosen where it has not.
	for (const t of ios.filter((t) => t.family === 'tablet'))
		assert.equal(t.screen.bars === undefined, ipadWithoutLayouts(t.version), t.id);
	assert.deepEqual(
		values(
			ios.filter((t) => t.family === 'tablet' && !ipadWithoutLayouts(t.version)).map((t) => t.screen),
			'bars'
		),
		new Set(['top', 'compact'])
	);
	assert.deepEqual(
		[
			...values(
				iosScreens.map(({ s }) => s),
				'text'
			)
		].sort(),
		[...IOS_TEXT].sort()
	);
});

test('no two settings always go together: every pair of key values meets somewhere', () => {
	const withBars = androidScreens.filter(({ s }) => s.bars);
	pairwise(
		'Android navigation × bars',
		withBars.map(({ s }) => ({ a: s.navigation, b: s.bars })),
		['gestural', 'threebutton'],
		BARS
	);
	pairwise(
		'Android bars × landscape',
		withBars.map(({ s }) => ({ a: s.bars, b: s.turned })),
		BARS,
		BOOL
	);
	pairwise(
		'Android text × landscape',
		androidScreens.map(({ s }) => ({ a: s.text, b: s.turned })),
		ANDROID_TEXT,
		BOOL
	);
	pairwise(
		'Android cutout × navigation',
		androidScreens.map(({ s }) => ({ a: s.cutout, b: s.navigation })),
		['none', 'tall', 'corner', 'hole'],
		['gestural', 'threebutton']
	);
	pairwise(
		'Android dark × family',
		androidScreens.map(({ t, s }) => ({ a: s.dark, b: t.family })),
		BOOL,
		['phone', 'tablet', 'foldable']
	);
	pairwise(
		'Android dark × landscape',
		androidScreens.map(({ s }) => ({ a: s.dark, b: s.turned })),
		BOOL,
		BOOL
	);
	pairwise(
		'Android display size × landscape',
		androidScreens
			.filter(({ t }) => t.family === 'phone')
			.map(({ s }) => ({ a: s.displaySize !== undefined, b: s.turned })),
		BOOL,
		BOOL
	);
	pairwise(
		'Android posture × dark',
		androidScreens.map(({ s }) => ({ a: s.posture, b: s.dark })),
		['closed', 'half', 'open'],
		BOOL
	);
	pairwise(
		'iOS text × landscape',
		iosScreens.map(({ s }) => ({ a: s.text, b: s.turned })),
		IOS_TEXT,
		BOOL
	);
	pairwise(
		'iOS dark × family',
		iosScreens.map(({ t, s }) => ({ a: s.dark, b: t.family })),
		BOOL,
		['phone', 'tablet']
	);
	pairwise(
		'iOS bars × landscape',
		iosScreens.filter(({ s }) => s.bars).map(({ s }) => ({ a: s.bars, b: s.turned })),
		['top', 'bottom', 'compact'],
		BOOL
	);
	pairwise(
		'iOS dark × Pro model',
		iosScreens.map(({ t, s }) => ({ a: s.dark, b: t.device.includes('Pro') })),
		BOOL,
		BOOL
	);
});

// ── Rules enforced by the schema ────────────────────────────────────────────────────────────────
test('the schema refuses settings a browser or screen cannot have', () => {
	const phone = android.find((t) => t.browser === 'chrome' && t.family === 'phone')!;
	const screen = phone.screens[0];
	const refused = (target: object, message: RegExp) => {
		const result = CheckedTarget.safeParse(target);
		assert.ok(!result.success, String(message));
		assert.match(result.error.message, message);
	};
	refused({ ...phone, screens: [{ ...screen, density: 320, displaySize: 300 }] }, /not both/);
	refused(
		{ ...phone, chrome: 'image', screens: [{ ...screen, bars: 'bottom' }] },
		/cannot move its bar/
	);
	refused(
		{ ...phone, browser: 'opera', chrome: undefined, screens: [{ ...screen, bars: 'top' }] },
		/cannot move/
	);
	refused(
		{ ...phone, family: 'tablet', screens: [{ ...screen, bars: 'top' }] },
		/phone-sized screen/
	);
	refused({ ...phone, browser: 'webview', chrome: undefined }, /pinned at/);
	refused({ ...phone, browser: 'firefox', chrome: undefined }, /pinned at/);
	refused({ ...desktop[0], scale: 1.75 }, /display scaling/);
	const iphone = ios.find((t) => t.browser === 'safari' && t.version === '15.5')!;
	refused({ ...iphone, screen: { ...iphone.screen, bars: 'compact' } }, /iOS 26/);
	refused({ ...iphone, browser: 'wkwebview', screen: { ...iphone.screen, bars: 'top' } }, /in-app/);
	refused({ ...iphone, screen: { ...iphone.screen, density: 3 } }, /Android setting/);
});

// ── Desktop ──────────────────────────────────────────────────────────────────────────────────────
test('desktop: Safari once, Windows scaling, Beta report-only, old releases by rule', () => {
	assert.deepEqual(
		desktop.filter((t) => t.browser === 'safari' && t.channel === 'stable').map((t) => t.id),
		['macos-26-safari']
	);
	assert.equal(of('old').filter((t) => t.browser === 'safari').length, 0);
	for (const browser of ['chrome', 'msedge', 'firefox'] as const)
		for (const scale of [1.25, 1.5])
			assert.ok(
				desktop.some((t) => t.browser === browser && t.scale === scale && groupOf(t) === 'windows'),
				`${browser} ${scale}`
			);
	for (const browser of ['chrome', 'msedge', 'firefox'] as const)
		assert.ok(
			desktop.some((t) => t.browser === browser && t.channel === 'beta'),
			browser
		);
	for (const t of targets)
		assert.equal(t.reportOnly, t.kind === 'desktop' && t.channel !== 'stable', t.id);
	assert.deepEqual(
		of('old').map((t) => `${t.browser}-${t.old}-${t.why}`),
		old.map((o) => `${o.browser}-${o.version}-${o.why}`)
	);
	for (const t of of('old'))
		assert.equal(
			t.runner,
			t.browser === 'firefox' && t.old < 120 ? 'ubuntu-22.04' : 'ubuntu-24.04'
		);
	const pictured = desktop.filter((t) => t.pictures);
	for (const browser of ['chrome', 'firefox', 'safari'] as const)
		assert.equal(pictured.filter((t) => t.browser === browser).length, 1, `one ${browser} pictures every page`);
	assert.equal(pictured.length, 3);
});

// Whether every page is swept exactly once is the suite's test: it owns how shards share the pages.
test('every width sweep has each of its shards exactly once', () => {
	for (const browser of ['chrome', 'firefox', 'safari'] as const) {
		const shards = of('sweep')
			.filter((t) => t.browser === browser)
			.map((t) => t.shard)
			.sort();
		assert.deepEqual(shards, [...Array(SWEEP_SHARDS).keys()], browser);
	}
});

// ── Order and slots ──────────────────────────────────────────────────────────────────────────────
/** A durations.json exactly as the publish module writes it. */
const durationsFile = (minutes: Record<string, number>) => {
	const file = join(mkdtempSync(join(root, 'durations-')), 'durations.json');
	const durations: Durations = {
		measured: '2026-12-19T22:10:00Z',
		run: 'https://github.com/owner/repo/actions/runs/123',
		minutes
	};
	writeFileSync(file, JSON.stringify(durations, null, '\t') + '\n');
	return file;
};

test('longest first, the shortest left every few, from measured durations', () => {
	const jobs = desktop.slice(0, 9);
	// Job i took 10 × (i + 1) minutes: the last is the longest.
	const durations = readDurations(
		durationsFile(Object.fromEntries(jobs.map((t, i) => [t.id, 10 * (i + 1)])))
	)!;
	assert.equal(INTERLEAVE, 4);
	const order = ordered(jobs, durations).map((t) => jobs.findIndex((j) => j.id === t.id));
	// Longest three, then the shortest, and so on until the two ends meet.
	assert.deepEqual(order, [8, 7, 6, 0, 5, 4, 3, 1, 2]);
	// A job not measured gets its estimate (75 minutes for a desktop): between 70 and 80.
	const partial = { ...durations, minutes: { [jobs[0].id]: 80, [jobs[1].id]: 70 } };
	assert.deepEqual(
		ordered([jobs[1], jobs[2], jobs[0]], partial).map((t) => t.id),
		[jobs[0].id, jobs[2].id, jobs[1].id]
	);
});

test('a durations file in another format fails, and none means estimates', () => {
	const dir = mkdtempSync(join(root, 'durations-'));
	assert.equal(readDurations(join(dir, 'none.json')), undefined);
	writeFileSync(join(dir, 'bad.json'), JSON.stringify({ seconds: { x: 60 } }));
	assert.throws(() => readDurations(join(dir, 'bad.json')));
	writeFileSync(
		join(dir, 'neg.json'),
		JSON.stringify({ measured: '2026-12-19T00:00:00Z', minutes: { x: -1 } })
	);
	assert.throws(() => readDurations(join(dir, 'neg.json')));
});

test("one matrix per system within the free plan's slots, one kept free", () => {
	const plans = plan(targets, undefined);
	assert.deepEqual(
		plans.map((p) => p.group),
		[...GROUPS]
	);
	assert.equal(
		plans.reduce((n, p) => n + p.targets.length, 0),
		targets.length
	);
	for (const p of plans) {
		assert.ok(p.targets.length > 0 && p.targets.length < MAX_JOBS, p.group);
		assert.ok(p.maxParallel >= 1 && p.maxParallel <= p.targets.length, p.group);
		for (const t of p.targets) assert.equal(groupOf(t), p.group, t.id);
	}
	assert.equal(plans.find((p) => p.group === 'macos')!.maxParallel, SLOTS.macos);
	assert.equal(
		plans.reduce((n, p) => n + p.maxParallel, 0),
		SLOTS.total - SLOTS.reserved
	);
	// macOS desktop and sweep jobs start among the simulators, not after all of them.
	const macos = plans.find((p) => p.group === 'macos')!.targets;
	assert.ok(macos.slice(0, INTERLEAVE).some((t) => t.kind !== 'ios'));
	const quick = macos.filter((t) => t.kind !== 'ios').length;
	for (let start = 0; start < quick * INTERLEAVE; start += INTERLEAVE)
		assert.ok(
			macos.slice(start, start + INTERLEAVE).some((t) => t.kind !== 'ios'),
			`no quick macOS job among ${start + 1} to ${start + INTERLEAVE}`
		);
});

test("the outputs carry each group's matrix and slots, and parse back to the targets", () => {
	const text = outputs(plan(targets, undefined));
	const lines = Object.fromEntries(
		text
			.trim()
			.split('\n')
			.map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)])
	);
	for (const group of GROUPS) {
		const include: unknown[] = JSON.parse(lines[`matrix-${group}`]).include;
		assert.ok(include.length > 0, group);
		for (const t of include) CheckedTarget.parse(t);
		assert.match(lines[`max-parallel-${group}`], /^\d+$/);
	}
});
