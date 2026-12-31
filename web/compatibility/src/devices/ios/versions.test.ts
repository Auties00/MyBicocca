import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	barEdge,
	barsPlan,
	barsProvenUpright,
	cameraSchemaOk,
	capsuleLayout,
	defaultsEqual,
	stageManager,
	windowFits,
	defaultsArgs,
	describeScreen,
	answersWithin,
	firstLife,
	safariStarts,
	startUntilListed,
	parseVersion,
	runtimeId,
	runtimeSource,
	screenCommands,
	windowModes,
	FIREFOX_PREFS,
	FIREFOX_PREVENT,
	type IosTarget
} from './versions.ts';
import { bodySize, contentSize } from '../../config/iosText.ts';
import { dividerDrag, noStageManager } from './ui.ts';
import { FIREFOX_ARGUMENTS } from './capabilities.ts';

const phone: IosTarget = {
	kind: 'ios',
	id: 'ios-18-iphone-16',
	runner: 'macos-26',
	reportOnly: false,
	browser: 'safari',
	version: '18.5',
	family: 'phone',
	device: 'iPhone 16',
	screen: { text: 1, dark: false, turned: false, bars: 'top' }
};

test('versions and runtimes', () => {
	assert.deepEqual(parseVersion('26.0.1'), { major: 26, minor: 0 });
	assert.deepEqual(parseVersion('18'), { major: 18, minor: 0 });
	assert.throws(() => parseVersion('latest'));
	assert.equal(runtimeId('15.5'), 'com.apple.CoreSimulator.SimRuntime.iOS-15-5');
	assert.equal(runtimeId('27.2.1'), 'com.apple.CoreSimulator.SimRuntime.iOS-27-2');
});

test('iOS 15.2, 15.4 and 15.5 come from Apple’s packages, pinned with their size; the others from xcodebuild', () => {
	for (const version of ['15.2', '15.4', '15.5']) {
		const source = runtimeSource(version);
		assert.ok(source.kind === 'package' && source.url.startsWith('https://') && source.size > 0, version);
	}
	assert.equal(runtimeSource('15.0').kind, 'xcodebuild');
	assert.deepEqual(runtimeSource('17.5'), { kind: 'xcodebuild', args: ['-downloadPlatform', 'iOS', '-buildVersion', '17.5'] });
	// From 26 Apple lists a universal and an arm64 runtime: the variant is named.
	assert.deepEqual(runtimeSource('26.0'), {
		kind: 'xcodebuild',
		args: ['-downloadPlatform', 'iOS', '-buildVersion', '26.0', '-architectureVariant', 'arm64']
	});
});

test('the text factor picks the nearest content size', () => {
	assert.equal(contentSize(1), 'large');
	assert.equal(contentSize(0.8), 'extra-small');
	assert.equal(contentSize(1.12), 'extra-large');
	assert.equal(contentSize(1.3), 'extra-extra-extra-large');
	assert.equal(contentSize(1.65), 'accessibility-medium');
	assert.equal(contentSize(2), 'accessibility-large');
	assert.equal(contentSize(5), 'accessibility-extra-extra-extra-large');
	assert.throws(() => contentSize(0));
	// What the page must see of it, in points.
	assert.deepEqual([1, 1.3, 1.65, 2, 2.71].map(bodySize), [17, 23, 28, 33, 47]);
});

test('the screen configuration as simctl commands', () => {
	assert.deepEqual(screenCommands('U', { text: 1.65, dark: true, turned: true }), [
		['simctl', 'ui', 'U', 'appearance', 'dark'],
		['simctl', 'ui', 'U', 'content_size', 'accessibility-medium']
	]);
	assert.deepEqual(screenCommands('U', { text: 1, dark: false, turned: false })[0], ['simctl', 'ui', 'U', 'appearance', 'light']);
});

test("Safari's tab bar values per iOS version", () => {
	assert.deepEqual(capsuleLayout('15.5', 'bottom'), { PreferredCapsuleLayoutStyle: 1 });
	assert.deepEqual(capsuleLayout('18.7', 'top'), { PreferredCapsuleLayoutStyle: 2 });
	assert.throws(() => capsuleLayout('18.7', 'compact'), /from iOS 26/);
	// From 26 a 1 is removed unless the Solarium migration is marked done.
	assert.deepEqual(capsuleLayout('26.0', 'bottom'), { PreferredCapsuleLayoutStyle: 1, HasMigratedToSolariumCapsuleLayoutStyle: true });
	assert.deepEqual(capsuleLayout('27.2', 'compact'), { PreferredCapsuleLayoutStyle: 3, HasMigratedToSolariumCapsuleLayoutStyle: true });
	assert.deepEqual(capsuleLayout('26.6', 'top'), { PreferredCapsuleLayoutStyle: 2, HasMigratedToSolariumCapsuleLayoutStyle: true });
});

test('defaults write arguments keep their types', () => {
	assert.deepEqual(defaultsArgs({ A: true, B: false, C: 3, D: 1.5, E: 'x' }), [
		['A', '-bool', 'YES'],
		['B', '-bool', 'NO'],
		['C', '-int', '3'],
		['D', '-float', '1.5'],
		['E', '-string', 'x']
	]);
});

test('the screen in words', () => {
	assert.equal(describeScreen(phone, phone.screen), 'content size large, text 100%, light, bars top');
	const pad = { ...phone, family: 'tablet' as const, device: 'iPad Air 11-inch (M3)' };
	assert.equal(describeScreen(pad, { ...phone.screen, turned: true, dark: true }), 'content size large, text 100%, dark, landscape, bars top');
	// A position that does not exist there is not claimed.
	assert.equal(describeScreen(pad, { ...phone.screen, bars: 'bottom' }), 'content size large, text 100%, light');
	// Where the map draws nothing, the report says so.
	assert.equal(describeScreen(phone, phone.screen, true), 'content size large, text 100%, light, bars top; map not drawn (no WebGL on the simulator)');
});

test('window modes per iPadOS version and iPad: Stage Manager only where the iPad has it', () => {
	assert.deepEqual(windowModes('15.5', 'iPad Pro (12.9-inch) (5th generation)'), ['full', 'split-half', 'split-third', 'slide-over']);
	assert.deepEqual(windowModes('18.7', 'iPad Pro 13-inch (M4)'), ['full', 'split-half', 'split-third', 'slide-over', 'stage-manager']);
	assert.deepEqual(windowModes('18.7', 'iPad (10th generation)'), ['full', 'split-half', 'split-third', 'slide-over']);
	assert.deepEqual(windowModes('16.4', 'iPad (10th generation)'), ['full', 'split-half', 'split-third', 'slide-over']);
	assert.deepEqual(windowModes('26.0', 'iPad Pro 13-inch (M4)'), ['full', 'ipados-windows', 'stage-manager']);
	assert.deepEqual(windowModes('26.6', 'iPad (A16)'), ['full', 'ipados-windows']);
});

test('which iPads have Stage Manager', () => {
	assert.equal(stageManager('iPad Pro (12.9-inch) (6th generation)', '16.4'), true);
	assert.equal(stageManager('iPad Pro (12.9-inch) (5th generation)', '16.0'), true);
	assert.equal(stageManager('iPad Pro (12.9-inch) (4th generation)', '16.0'), false);
	assert.equal(stageManager('iPad Pro (12.9-inch) (4th generation)', '16.1'), true);
	assert.equal(stageManager('iPad Pro (11-inch) (4th generation)', '17.5'), true);
	assert.equal(stageManager('iPad Pro 13-inch (M5)', '27.2'), true);
	assert.equal(stageManager('iPad Air (5th generation)', '17.5'), true);
	assert.equal(stageManager('iPad Air (4th generation)', '17.5'), false);
	assert.equal(stageManager('iPad Air 11-inch (M2)', '18.7'), true);
	assert.equal(stageManager('iPad (10th generation)', '18.7'), false);
	assert.equal(stageManager('iPad mini (6th generation)', '18.7'), false);
	assert.equal(stageManager('iPad Pro 13-inch (M4)', '15.5'), false);
});

test('the Split View divider is dragged from whichever side the browser is on', () => {
	const screen = { width: 1024, height: 1366 };
	assert.deepEqual(dividerDrag({ x: 0, y: 0, width: 507, height: 1366 }, screen, 0.32), [{ x: 511, y: 683 }, { x: 1024 * 0.32, y: 683 }, 0.6]);
	assert.deepEqual(dividerDrag({ x: 517, y: 0, width: 507, height: 1366 }, screen, 0.25), [{ x: 513, y: 683 }, { x: 1024 * 0.75, y: 683 }, 0.6]);
	assert.deepEqual(dividerDrag({ x: 0, y: 0, width: 795, height: 820 }, { width: 1180, height: 820 }, 0.5), [{ x: 799, y: 410 }, { x: 590, y: 410 }, 0.6]);
});

test('bar positions per browser, device and version, and those that do not exist', () => {
	const pad = { browser: 'safari' as const, family: 'tablet' as const, device: 'iPad (10th generation)' };
	assert.deepEqual(barsPlan(phone, '18.7', 'bottom'), { plist: 'safari', values: { PreferredCapsuleLayoutStyle: 1 } });
	assert.match((barsPlan(phone, '18.7', 'compact') as { unsupported: string }).unsupported, /from iOS 26/);
	assert.deepEqual(barsPlan(pad, '18.7', 'compact'), { plist: 'safari', values: { EnableStandaloneTabBar: false } });
	assert.deepEqual(barsPlan(pad, '15.5', 'top'), { plist: 'safari', values: { EnableStandaloneTabBar: true } });
	assert.match((barsPlan(pad, '26.0', 'compact') as { unsupported: string }).unsupported, /26\.4/);
	assert.deepEqual(barsPlan(pad, '26.6', 'compact'), { plist: 'safari', values: { EnableStandaloneTabBar: false } });
	assert.match((barsPlan(pad, '18.7', 'bottom') as { unsupported: string }).unsupported, /no bottom/);
	const firefox = { ...phone, browser: 'firefox' as const };
	assert.deepEqual(barsPlan(firefox, '27.2', 'bottom'), { plist: 'firefox', values: { 'testProfile.SearchBarPositionUsersPrefsKey': 'bottom' } });
	assert.ok('unsupported' in barsPlan({ ...firefox, family: 'tablet', device: 'iPad (A16)' }, '27.2', 'bottom'));
	assert.ok('unsupported' in barsPlan(firefox, '27.2', 'compact'));
	assert.ok('unsupported' in barsPlan({ ...phone, browser: 'wkwebview' }, '27.2', 'top'));
	assert.equal(barEdge('compact'), 'bottom');
	assert.equal(barEdge('top'), 'top');
	// Phones prove the address bar upright (landscape puts it at the top); the iPad's is at the top either way.
	assert.equal(barsProvenUpright(phone), true);
	assert.equal(barsProvenUpright(pad), false);
	assert.equal(barsProvenUpright({ family: 'tablet', device: 'iPad (9th generation)' }), false);
});

test('what defaults read prints is compared with what was written', () => {
	assert.equal(defaultsEqual('1', true), true);
	assert.equal(defaultsEqual('0', false), true);
	assert.equal(defaultsEqual('1', false), false);
	assert.equal(defaultsEqual('3', 3), true);
	assert.equal(defaultsEqual('bottom', 'bottom'), true);
	assert.equal(defaultsEqual(undefined, 1), false);
});

test("Safari's default_preferences table must have the columns written", () => {
	assert.equal(cameraSchemaOk('0|id|INTEGER|0||1\n1|preference|TEXT|1||0\n2|default_value|INTEGER|0||0\n'), true);
	assert.equal(cameraSchemaOk('0|preference|TEXT|1||0\n1|value|INTEGER|0||0'), false);
	assert.equal(cameraSchemaOk(''), false);
});

test('a window mode is proven by the window it gives', () => {
	const screen = { width: 1024, height: 1366 };
	const whole = { x: 0, y: 0, ...screen };
	assert.equal(windowFits('full', whole, screen), true);
	assert.equal(windowFits('full', { x: 0, y: 0, width: 507, height: 1366 }, screen), false);
	assert.equal(windowFits('split-half', { x: 0, y: 0, width: 507, height: 1366 }, screen), true);
	assert.equal(windowFits('split-half', { x: 517, y: 0, width: 507, height: 1366 }, screen), true);
	// Upright there is no half, only two thirds: 647 of 1032 (18.6), 639 of 1024 (17.5), 490 of 820.
	assert.equal(windowFits('split-half', { x: 0, y: 0, width: 647, height: 1376 }, { width: 1032, height: 1376 }), true);
	assert.equal(windowFits('split-half', { x: 0, y: 0, width: 639, height: 1366 }, screen), true);
	assert.equal(windowFits('split-half', { x: 0, y: 0, width: 375, height: 1366 }, screen), false);
	// On its side there is one, and two thirds is not it.
	assert.equal(windowFits('split-half', { x: 0, y: 0, width: 678, height: 1032 }, { width: 1376, height: 1032 }), true);
	assert.equal(windowFits('split-half', { x: 0, y: 0, width: 850, height: 1032 }, { width: 1376, height: 1032 }), false);
	assert.equal(windowFits('split-third', { x: 0, y: 0, width: 320, height: 1366 }, screen), true);
	assert.equal(windowFits('split-third', { x: 704, y: 0, width: 320, height: 1366 }, screen), true);
	assert.equal(windowFits('split-third', { x: 0, y: 0, width: 507, height: 1366 }, screen), false);
	// Slide Over floats: a window of the same width, away from the edges or shorter, is not Split View.
	assert.equal(windowFits('slide-over', { x: 694, y: 24, width: 320, height: 1320 }, screen), true);
	assert.equal(windowFits('split-third', { x: 694, y: 24, width: 320, height: 1320 }, screen), false);
	assert.equal(windowFits('slide-over', { x: 704, y: 0, width: 320, height: 1366 }, screen), false);
	assert.equal(windowFits('stage-manager', { x: 100, y: 100, width: 800, height: 1000 }, screen), true);
	assert.equal(windowFits('ipados-windows', whole, screen), false);
});

test('a Stage Manager listed for an iPad without it fails naming the iPad and the list to fix', () => {
	assert.equal(
		noStageManager('iPad Air (5th generation)', '17.5', 'Control Center').message,
		'Stage Manager listed for iPad Air (5th generation) on 17.5 but Control Center has no control: fix versions.ts'
	);
});

test('only iOS 17 keeps the first Safari of a boot open, longer than the 15 s that were enough', () => {
	assert.equal(firstLife('17.5'), 20000);
	for (const version of ['15.4', '15.5', '18.6', '26.0', '26.5']) assert.equal(firstLife(version), 0);
});

test('only on iOS 17 is a Safari that lists no page started again, twice at most', () => {
	assert.equal(safariStarts('17.5'), 3);
	for (const version of ['15.4', '15.5', '18.6', '26.0', '26.5']) assert.equal(safariStarts(version), 1);
});

test('a browser is started until its page is listed, and no more often than allowed', async () => {
	const run = async (starts: number, answers: boolean[]) => {
		const did: string[] = [];
		const used = await startUntilListed(
			starts,
			async (n) => void did.push(`start${n}`),
			async () => {
				did.push('look');
				return answers.shift() ?? false;
			}
		);
		return [used, did.join(' ')];
	};
	assert.deepEqual(await run(1, []), [1, 'start1']);
	assert.deepEqual(await run(3, [true]), [1, 'start1 look']);
	assert.deepEqual(await run(3, [false, true]), [2, 'start1 look start2 look']);
	assert.deepEqual(await run(3, [false, false]), [3, 'start1 look start2 look start3']);
});

test('a page that is asked for and never answered for is given up in time', async () => {
	const late = (ms: number, answer: boolean) => () => new Promise<boolean>((done) => setTimeout(done, ms, answer).unref());
	// The test's own hold on the process: the waits above let it end.
	const hold = setInterval(() => {}, 1000);
	try {
		const t0 = Date.now();
		assert.equal(await answersWithin(100, late(60_000, true)), false);
		assert.ok(Date.now() - t0 < 5000);
		assert.equal(await answersWithin(5000, late(10, true), 10), true);
		const answers = [false, false, true];
		assert.equal(await answersWithin(5000, async () => answers.shift()!, 10), true);
		assert.equal(await answersWithin(50, async () => false, 10), false);
		await assert.rejects(answersWithin(5000, () => Promise.reject(Error('gone'))), /gone/);
	} finally {
		clearInterval(hold);
	}
});

test("Firefox's settings are written under the profile it runs: testProfile, as FIREFOX_PERFORMANCE_TEST makes it", () => {
	assert.ok(FIREFOX_ARGUMENTS.includes('FIREFOX_PERFORMANCE_TEST'));
	assert.equal(FIREFOX_PREFS, 'testProfile.');
	assert.deepEqual(Object.keys(FIREFOX_PREVENT), ['testProfile.saveLogins']);
});
