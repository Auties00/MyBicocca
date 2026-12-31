import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { ANDROID_LEVELS, ANDROID_TEXT, androidText, androidTextMax, imageChromeBelow, mayTurn, noSystemDark } from './android.ts';
import { below, IOS, IOS_LEFT_OUT, IOS_PARTS, IOS_TEXT, IOS_ALLOWED, IOS_GATE, IOS_UNSUPPORTED } from './ios.ts';
import { partHas } from '../suite/context.ts';
import { FIRST, isFirst, listedAs } from './first.ts';
import { GROUPS, groupOf, jobName, MAC_GROUPS, targetOfJob } from './groups.ts';
import { DRAWN_NARROW, SIGNED_IN, SWEEP_SHARDS, targets } from './matrix.ts';
import { inParts, whole } from './parts.ts';
import { calls, lasts, ordered, outputs, plan, readDurations, RISKY, shares } from './plan.ts';
import { expired, quarantine, quarantined } from './quarantine.ts';
import { GIVEN, ITS_OWN } from './githubRunners.ts';
import { provider, seed } from './runners.ts';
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

test('unique jobs on allowed runners', () => {
	assert.equal(new Set(targets.map((t) => t.id)).size, targets.length);
	for (const t of targets) assert.ok(provider.labels.includes(t.runner), `${t.id}: ${t.runner}`);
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
	// A target run in parts is named without them, and held in all.
	const parts = targets.filter((t) => whole(t) === 'android-29-tablet-chrome-2');
	assert.deepEqual(quarantined(parts, { 'android-29-tablet-chrome-2': entry }).map((t) => t.quarantine), [entry, entry]);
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
	for (const t of targets) assert.equal(t.quarantine, quarantine[whole(t)], t.id);
});

// ── Platforms ────────────────────────────────────────────────────────────────────────────────────
test('every iOS release has three iPhones and two iPads, one screen each', () => {
	const versions = IOS.map((r) => r.version);
	assert.equal(versions[0], lowest.safari, 'from the oldest supported Safari');
	assert.equal(new Set(versions).size, versions.length, 'each release once');
	versions.slice(1).forEach((v, i) => assert.ok(below(versions[i], v), `${versions[i]} before ${v}`));
	for (const { version } of IOS) {
		// A target run in parts (IOS_PARTS) is still one target: counted once, by its first part.
		const safari = ios.filter((t) => t.version === version && t.browser === 'safari' && (t.part?.index ?? 1) === 1);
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
		assert.equal(provider.system(t.runner), 'macos', t.id);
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

test('below the oldest supported Safari, one iOS past app.html\'s gate (allowed) and one below it (turned away)', () => {
	assert.ok(below(IOS_UNSUPPORTED, IOS_GATE), 'turned away: below the gate');
	assert.ok(!below(IOS_ALLOWED, IOS_GATE) && below(IOS_ALLOWED, lowest.safari), 'allowed: past the gate, not supported');
	assert.ok(!below(lowest.safari, lowest.safari));
	assert.ok(below('9.3', '15.5'));
	assert.deepEqual(
		ios.filter((t) => below(t.version, lowest.safari)).map((t) => t.version).sort(),
		[IOS_UNSUPPORTED, IOS_ALLOWED].sort()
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

test('Chrome 138 on Android 9 keeps its address bar at the top; the other Chromes move theirs', () => {
	const old = android.filter((t) => t.browser === 'chrome' && t.chrome === 'pinned' && t.api === '28' && t.family === 'phone');
	assert.ok(old.length);
	for (const t of old) assert.deepEqual(t.screens.map((s) => s.bars), ['top'], t.id);
	assert.ok(android.some((t) => t.browser === 'chrome' && t.api !== '28' && t.screens.some((s) => s.bars === 'bottom')));
});

test('Android 9 has no cutout, with which its SystemUI dies on a turn, nor a tablet on Android 12, whose SystemUI dies at boot; the later levels together have every one, on phones and on tablets', () => {
	const turned = androidScreens.filter(({ t }) => t.api === '28' && !imageChromeBelow(t));
	assert.ok(turned.length);
	for (const { t, s } of turned) assert.equal(s.cutout, 'none', t.id);
	const tablets31 = androidScreens.filter(({ t }) => t.api === '31' && t.family === 'tablet');
	assert.ok(tablets31.length);
	for (const { t, s } of tablets31) assert.equal(s.cutout, 'none', t.id);
	// Its phones keep theirs.
	assert.ok(androidScreens.some(({ t, s }) => t.api === '31' && t.family === 'phone' && s.cutout !== 'none'));
	for (const family of ['phone', 'tablet'])
		assert.deepEqual(
			values(androidScreens.filter(({ t }) => t.api !== '28' && t.family === family).map(({ s }) => s), 'cutout'),
			new Set(['none', 'tall', 'corner', 'hole']),
			family
		);
	// Each later level draws one on a phone and on a tablet (Android 12 on a phone only); which ones, the seed picks.
	for (const level of ANDROID_LEVELS.slice(1))
		for (const family of ['phone', 'tablet'].filter((f) => !(level === '31' && f === 'tablet')))
			assert.ok(androidScreens.some(({ t, s }) => t.api === level && t.family === family && s.cutout !== 'none'), `Android level ${level}, ${family}`);
});

test('Chrome on Android 9 has light screens only: it leaves the system dark mode out of the page', () => {
	const nine = androidScreens.filter(({ t }) => noSystemDark(t));
	assert.ok(nine.length);
	for (const { t, s } of nine) assert.equal(s.dark, false, t.id);
	// Its other browsers keep dark screens.
	assert.ok(androidScreens.some(({ t, s }) => t.api === '28' && t.browser !== 'chrome' && s.dark));
});

test('the in-app views run on Android: Custom Tabs and a pinned WebView', () => {
	assert.ok(android.some((t) => t.browser === 'customtabs' && t.host));
	assert.ok(android.some((t) => t.browser === 'webview' && t.browserVersion));
});

/** An Android job's emulator: its id without the numbers of its part and its configuration. */
const emulatorOf = (id: string) => whole({ id }).replace(/-\d$/, '');

test('ids name no browser release that changes with the pins', () => {
	for (const t of android) {
		assert.match(whole(t), /-[1-3]$/, `${t.id}: the configuration's number`);
		assert.doesNotMatch(emulatorOf(t.id), /-\d+$/, t.id);
	}
});

test('each Android emulator has one to three screens, one target each, derived from its id alone', () => {
	const android = of('android').filter((t) => (t.part?.index ?? 1) === 1);
	// One configuration per target, numbered from 1 with none missing: a phone and a foldable three, a tablet two.
	const byEmulator = new Map<string, string[]>();
	for (const t of android) {
		assert.equal(t.screens.length, 1, t.id);
		byEmulator.set(emulatorOf(t.id), [...(byEmulator.get(emulatorOf(t.id)) ?? []), whole(t)]);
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
	assert.deepEqual(JSON.parse(again.stdout), JSON.parse(JSON.stringify(of('android'))));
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
/** The screens that may be turned on their side: tablets and unfolded foldables (android.ts `mayTurn`). */
const androidTurning = androidScreens.filter(({ t, s }) => mayTurn(t.family, s.posture));
const ipads = iosScreens.filter(({ t }) => t.family === 'tablet');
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

test("Android 11's image with the Play Store asks for no text above 1.3, which is all it takes", () => {
	// It refuses a font_scale above 1.3 ("Invalid value: 1.5 for setting: font_scale"); Android 11's Google
	// APIs image took 1.5, 2 and 2.3 (Firefox and Opera, CI run 51976516744).
	const capped = android.filter((t) => androidTextMax(t) !== undefined);
	assert.ok(capped.length);
	for (const t of capped) {
		assert.equal(t.api, '30', t.id);
		assert.equal(t.image, 'playstore', t.id);
		for (const s of t.screens) assert.ok(s.text <= 1.3, `${t.id} ${s.text}`);
	}
	const sizes = (t: (typeof android)[number]) => t.screens.map((s) => s.text);
	assert.ok(android.some((t) => t.api === '30' && t.image === 'google_apis' && sizes(t).some((x) => x > 1.3)), 'Firefox and Opera on Android 11 keep their large text');
	// The large ones stay large: drawn 1.5 or 2, they ask 1.3, never less; everything else asks what it drew.
	const playstore = { api: '30', image: 'playstore' };
	assert.equal(androidText(playstore, 2), 1.3);
	assert.equal(androidText(playstore, 1.5), 1.3);
	assert.equal(androidText(playstore, 1.15), 1.15);
	for (const level of ANDROID_LEVELS)
		for (const image of ['playstore', 'google_apis'])
			if (level !== '30' || image !== 'playstore') for (const text of ANDROID_TEXT) assert.equal(androidText({ api: level, image }, text), text, `${level} ${image}`);
});

test('phones and closed foldables stay upright; tablets and unfolded foldables are turned in some jobs', () => {
	const upright = (what: string, screens: readonly { t: { id: string }; s: { turned: boolean } }[]) =>
		assert.deepEqual(screens.filter(({ s }) => s.turned).map(({ t }) => t.id), [], what);
	upright('Android phones', androidScreens.filter(({ t }) => t.family === 'phone'));
	upright('closed foldables', androidScreens.filter(({ s }) => s.posture === 'closed'));
	upright('iPhones', iosScreens.filter(({ t }) => t.family === 'phone'));
	for (const [what, screens] of [
		['Android tablets', androidTurning.filter(({ t }) => t.family === 'tablet')],
		['half-folded foldables', androidTurning.filter(({ s }) => s.posture === 'half')],
		['open foldables', androidTurning.filter(({ s }) => s.posture === 'open')],
		['iPads', ipads],
		['iPads of the oldest supported iOS', ipads.filter(({ t }) => t.version === lowest.safari)]
	] as const)
		assert.deepEqual(new Set(screens.map(({ s }) => s.turned)), new Set([true, false]), what);
});

test('no two settings always go together: every pair of key values meets somewhere', () => {
	const withBars = androidScreens.filter(({ s }) => s.bars);
	pairwise(
		'Android navigation × bars',
		withBars.map(({ s }) => ({ a: s.navigation, b: s.bars })),
		['gestural', 'threebutton'],
		BARS
	);
	// Bars move only on a phone's screen and a closed foldable's, which stay upright: no pair with landscape.
	pairwise(
		'Android text × landscape, on tablets and unfolded foldables',
		androidTurning.map(({ s }) => ({ a: s.text, b: s.turned })),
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
		'Android dark × landscape, on tablets and unfolded foldables',
		androidTurning.map(({ s }) => ({ a: s.dark, b: s.turned })),
		BOOL,
		BOOL
	);
	// A display size under 320 dp is a phone's, and phones stay upright: it meets the dark theme instead.
	pairwise(
		'Android display size × dark, on phones',
		androidScreens
			.filter(({ t }) => t.family === 'phone')
			.map(({ s }) => ({ a: s.displaySize !== undefined, b: s.dark })),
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
		'iOS text × landscape, on iPads',
		ipads.map(({ s }) => ({ a: s.text, b: s.turned })),
		IOS_TEXT,
		BOOL
	);
	pairwise(
		'iOS dark × family',
		iosScreens.map(({ t, s }) => ({ a: s.dark, b: t.family })),
		BOOL,
		['phone', 'tablet']
	);
	// The compact bar and the light theme met landscape only on iPhones, which now stay upright: two iPads
	// are turned by name (ios.ts TURNED_IPADS).
	pairwise(
		'iOS dark × landscape, on iPads',
		ipads.map(({ s }) => ({ a: s.dark, b: s.turned })),
		BOOL,
		BOOL
	);
	pairwise(
		'iOS bars × landscape, on iPads',
		ipads.filter(({ s }) => s.bars).map(({ s }) => ({ a: s.bars, b: s.turned })),
		['top', 'compact'],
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
		['macos-15-safari']
	);
	assert.equal(of('old').filter((t) => t.browser === 'safari').length, 0);
	for (const browser of ['chrome', 'msedge', 'firefox'] as const)
		for (const scale of [1.25, 1.5])
			assert.ok(
				desktop.some((t) => t.browser === browser && t.scale === scale && provider.system(t.runner) === 'windows'),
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
	// One desktop of each engine looks whether every page is drawn at its narrowest size too.
	const narrow = desktop.filter((t) => DRAWN_NARROW.includes(t.id));
	assert.equal(narrow.length, DRAWN_NARROW.length, 'each is a target of the matrix');
	assert.deepEqual(narrow.map((t) => t.browser).sort(), ['chrome', 'firefox', 'safari']);
	// The production build signed in: the same desktops and one phone, on one screen.
	const signedIn = targets.filter((t) => SIGNED_IN.includes(whole(t)));
	assert.deepEqual([...new Set(signedIn.map(whole))].sort(), [...SIGNED_IN].sort(), 'each is a target of the matrix');
	assert.deepEqual(SIGNED_IN.slice(0, 3), DRAWN_NARROW);
	assert.ok(signedIn.slice(3).every((t) => t.kind === 'android' && t.family === 'phone' && t.screens.length === 1));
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

// ── Order and share ──────────────────────────────────────────────────────────────────────────────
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

test('the first devices start with the quickest, the others with the risky ones and then the longest, by measured durations', () => {
	const jobs = desktop.filter((t) => !RISKY.test(t.id) && !isFirst(t)).slice(0, 5);
	const durations = readDurations(durationsFile(Object.fromEntries(jobs.map((t, i) => [t.id, 10 * (i + 1)]))))!;
	const risky = targets.find((t) => t.id === 'opera')!;
	assert.deepEqual(ordered([...jobs, risky], { ...durations, minutes: { ...durations.minutes, opera: 1 } }), [risky, ...[...jobs].reverse()]);
	const first = targets.filter((t) => isFirst(t)).slice(0, 3);
	assert.deepEqual(ordered(first, { ...durations, minutes: { [first[0].id]: 3, [first[1].id]: 1, [first[2].id]: 2 } }), [first[1], first[2], first[0]]);
	// A job not measured gets its estimate (75 minutes for a desktop): between 70 and 80.
	const partial = { ...durations, minutes: { [jobs[0].id]: 80, [jobs[1].id]: 70 } };
	assert.deepEqual(ordered([jobs[1], jobs[2], jobs[0]], partial), [jobs[0], jobs[2], jobs[1]]);
	// Every name in the pattern still names a target.
	for (const id of ['android-33-phone-firefox-3-part1', 'android-34-foldable-chrome-3-part2', 'android-30-phone-opera-3-part1', 'ios-26.5-phone-3-part1', 'opera', 'vivaldi', 'chrome-141', 'windows-2025-firefox-125'])
		assert.ok(RISKY.test(id) && targets.some((t) => t.id === id), id);
	for (const id of ['android-33-phone-chrome-2-part1', 'ios-27.2-phone-firefox', 'chrome-140', 'windows-2025-firefox'])
		assert.ok(!RISKY.test(id), id);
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

test('every target is in the group its system and kind say, on a runner whose share it takes', () => {
	const group = (id: string) => groupOf(targets.find((t) => whole(t) === id)!);
	assert.equal(group('android-33-phone-chrome-1'), 'Android 9 to 13');
	assert.equal(group('android-34-phone-chrome-1'), 'Android 14 to 17');
	assert.equal(group('android-37.0-phone-chrome-1'), 'Android 14 to 17');
	assert.equal(group('brave'), 'Linux');
	assert.equal(group('chrome-91'), 'Older browsers');
	assert.equal(group('macos-15-safari'), 'iOS and macOS');
	assert.equal(group('ios-15.5-phone-1'), 'iOS and macOS');
	for (const t of targets)
		assert.equal(MAC_GROUPS.includes(groupOf(t)), provider.system(t.runner) === 'macos', t.id);
});

test("a target is found by its job's name, and the run's other jobs are no target", () => {
	for (const t of targets) assert.equal(targetOfJob(jobName(groupOf(t), t.id)), t.id);
	for (const name of ['Prototypes / opera', 'opera', 'Check, test & build', 'Linux'])
		assert.equal(targetOfJob(name), undefined, name);
});

test('one matrix per group, each below what GitHub takes in one', () => {
	const plans = plan(targets);
	assert.deepEqual(plans.map((p) => p.group), [...GROUPS]);
	assert.equal(plans.reduce((n, p) => n + p.targets.length, 0), targets.length);
	for (const p of plans) {
		assert.ok(p.targets.length > 0 && p.targets.length < provider.maxJobs, `${p.group}: ${p.targets.length} jobs`);
		for (const t of p.targets) assert.equal(groupOf(t), p.group, t.id);
	}
	assert.deepEqual(plan([]), [], 'a group of nothing has no matrix: GitHub refuses an empty one');
});

test("a run's share is all that GitHub gives, less what the run itself needs beside its devices", () => {
	for (const kind of ['macos', 'others'] as const) assert.equal(provider.share[kind] + ITS_OWN[kind], GIVEN[kind], kind);
});

test("all that a run has at once is its share, and no group waits for another's", () => {
	const { first, groups } = calls(targets);
	for (const mac of [true, false]) {
		const own = [...first, ...groups].filter((p) => MAC_GROUPS.includes(p.group) === mac);
		assert.equal(own.reduce((n, p) => n + p.maxParallel, 0), mac ? provider.share.macos : provider.share.others, 'the first devices and the others together, and none of it unused');
	}
	// A machine more for the group that ends last is one less for another, which would then end later than that.
	const others = groups.filter((p) => !MAC_GROUPS.includes(p.group));
	const end = Math.max(...others.map((p) => lasts(p.targets, p.maxParallel)));
	for (const p of others) assert.ok(p.maxParallel === 1 || lasts(p.targets, p.maxParallel - 1) >= end * 0.99, `${p.group} could do with fewer`);
	// The same machines however little is left to test, so that two runs of pull requests share no more than one's.
	const few = groups.flatMap((p) => p.targets.slice(0, 30));
	for (const p of calls(few).groups) assert.equal(p.maxParallel, Math.min(p.targets.length, groups.find((g) => g.group === p.group)!.maxParallel), p.group);
	assert.deepEqual([...shares(few.slice(0, 2), { macos: 5, others: 5 }).values()], [2], 'no more machines than jobs');
});

test("the outputs carry each group's matrix, the first devices apart, and parse back to the targets", () => {
	const read = (text: string) => Object.fromEntries(text.trim().split('\n').map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
	const lines = read(outputs(targets, undefined));
	assert.deepEqual(Object.keys(lines), ['first', 'first-macos', 'groups', 'groups-macos']);
	const groups = (output: string): { group: string; targets: string; 'max-parallel': number }[] => JSON.parse(lines[output]!).include;
	const idsOf = (output: string) =>
		groups(output).flatMap((g) => {
			assert.ok(Number.isInteger(g['max-parallel']) && g['max-parallel'] > 0, g.group);
			assert.equal(MAC_GROUPS.includes(g.group as (typeof GROUPS)[number]), output.endsWith('-macos'), g.group);
			return (JSON.parse(g.targets) as { include: unknown[] }).include.map((t) => CheckedTarget.parse(t).id);
		});
	const all = Object.keys(lines).flatMap(idsOf);
	assert.deepEqual([...all].sort(), targets.map((t) => t.id).sort(), 'every target once');
	assert.deepEqual([...idsOf('first'), ...idsOf('first-macos')].sort(), targets.filter(isFirst).map((t) => t.id).sort());
	// Nothing left to run, as for a commit whose files an earlier run passed: every line is empty.
	assert.deepEqual(Object.values(read(outputs([], undefined))), ['', '', '', '']);
	// GitHub keeps at most 1 MB of outputs for a job, counted in UTF-16.
	assert.ok(outputs(targets, undefined).length * 2 < 2 ** 20 / 2);
});

test('the first devices: every name is of the matrix, all their parts and shards, and no Firefox for iOS, which they would wait for', () => {
	const first = targets.filter(isFirst);
	assert.deepEqual([...new Set(first.map(listedAs))].sort(), [...FIRST].sort());
	assert.equal(new Set(FIRST).size, FIRST.length);
	for (const id of ['widths-chrome', 'ios-27.2-phone-2']) assert.ok(first.filter((t) => listedAs(t) === id).length > 1, id);
	assert.ok(!first.some((t) => t.kind === 'ios' && t.browser === 'firefox'));
	const newest = (kind: 'android' | 'ios') =>
		targets
			.filter((t) => t.kind === kind && t.family === 'phone' && t.browser === (kind === 'android' ? 'chrome' : 'safari'))
			.map((t) => (t.kind === 'android' ? t.api : t.kind === 'ios' ? t.version : ''))
			.sort((a, b) => Number.parseFloat(b) - Number.parseFloat(a))[0];
	assert.ok(first.some((t) => t.kind === 'android' && t.browser === 'chrome' && t.api === newest('android')), 'the current Android phone');
	assert.ok(first.some((t) => t.kind === 'ios' && t.browser === 'safari' && t.version === newest('ios')), 'the current iPhone');
	for (const browser of ['chrome', 'firefox']) {
		const oldest = Math.min(...targets.flatMap((t) => (t.kind === 'old' && t.browser === browser ? [t.old] : [])));
		assert.ok(first.some((t) => t.kind === 'old' && t.browser === browser && t.old === oldest), `the oldest ${browser}`);
	}
});

test('an iOS target run in parts: one job each, the same screen, every scenario in exactly one', () => {
	const target = targets.find((t) => t.kind === 'ios' && !t.part);
	if (target?.kind !== 'ios') throw Error('No iOS target');
	const parts = inParts(target, 3);
	assert.deepEqual(parts.map((p) => p.id), [1, 2, 3].map((k) => `${target.id}-part${k}`));
	for (const part of parts) assert.deepEqual(part.screen, target.screen);
	for (let n = 0; n < 50; n++) assert.equal(parts.filter((p) => partHas(n, p.part)).length, 1, `scenario ${n}`);
	assert.deepEqual(inParts(target, 1), [target]);
	assert.ok(partHas(7, undefined));
	// The versions measured near the limit run in parts; every other target is one job.
	assert.deepEqual(IOS_PARTS, { '27.2': 3, '27.0': 3, '26.5': 2, '26.0': 2, '18.6': 2, '17.5': 2, '15.5': 2 });
	const counts: Readonly<Record<string, number>> = IOS_PARTS;
	for (const t of targets) if (t.kind === 'ios') assert.equal(t.part?.of, counts[t.version], t.id);
});
