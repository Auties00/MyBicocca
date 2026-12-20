import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	barEdge,
	barsPlan,
	cameraSchemaOk,
	capsuleLayout,
	defaultsEqual,
	stageManager,
	windowFits,
	contentSize,
	defaultsArgs,
	describeScreen,
	noWebGL,
	parseVersion,
	runtimeId,
	runtimeSource,
	screenCommands,
	windowModes,
	xcodeFor,
	type IosTarget
} from './versions.ts';
import { dividerDrag, noStageManager } from './ui.ts';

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

test('iOS 15.4 and 15.5 come from Apple’s packages, pinned with their size; the others from xcodebuild', () => {
	assert.deepEqual(runtimeSource('15.5'), {
		kind: 'package',
		url: 'https://devimages-cdn.apple.com/downloads/xcode/simulators/com.apple.pkg.iPhoneSimulatorSDK15_5-15.5.1.1653527639.dmg',
		size: 5415504705
	});
	assert.deepEqual(runtimeSource('15.4'), {
		kind: 'package',
		url: 'https://devimages-cdn.apple.com/downloads/xcode/simulators/com.apple.pkg.iPhoneSimulatorSDK15_4-15.4.1.1650505652.dmg',
		size: 5410170892
	});
	assert.equal(runtimeSource('15.2').kind, 'xcodebuild');
	assert.deepEqual(runtimeSource('26.0'), { kind: 'xcodebuild', args: ['-downloadPlatform', 'iOS', '-buildVersion', '26.0'] });
});

test('only iOS 16.4 switches Xcode', () => {
	assert.deepEqual(xcodeFor('16.4'), { app: '/Applications/Xcode_16.2.app', platform: '18.2' });
	assert.equal(xcodeFor('16.0'), undefined);
	assert.equal(xcodeFor('18.7'), undefined);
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
	assert.equal(describeScreen(phone, phone.screen), 'portrait, text large, light, bar top');
	const pad = { ...phone, family: 'tablet' as const, device: 'iPad Air 11-inch (M3)' };
	assert.equal(describeScreen(pad, { ...phone.screen, turned: true, dark: true }), 'landscape, text large, dark, bar top');
	// A position that does not exist there is not claimed.
	assert.equal(describeScreen(pad, { ...phone.screen, bars: 'bottom' }), 'portrait, text large, light');
});

test('WebGL is off on the iPad Pro and on macOS 15 hosts', () => {
	assert.equal(noWebGL('iPad Pro 13-inch (M4)', 25), true);
	assert.equal(noWebGL('iPhone 16', 24), true);
	assert.equal(noWebGL('iPhone 16', 25), false);
	assert.equal(noWebGL('iPad Air 11-inch (M3)', 25), false);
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
	assert.deepEqual(dividerDrag({ x: 0, y: 0, width: 507, height: 1366 }, screen), [{ x: 511, y: 683 }, { x: 1024 * 0.32, y: 683 }, 0.6]);
	assert.deepEqual(dividerDrag({ x: 517, y: 0, width: 507, height: 1366 }, screen), [{ x: 513, y: 683 }, { x: 1024 * 0.68, y: 683 }, 0.6]);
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
	assert.deepEqual(barsPlan(firefox, '27.2', 'bottom'), { plist: 'firefox', values: { 'profile.SearchBarPositionUsersPrefsKey': 'bottom' } });
	assert.ok('unsupported' in barsPlan({ ...firefox, family: 'tablet', device: 'iPad (A16)' }, '27.2', 'bottom'));
	assert.ok('unsupported' in barsPlan(firefox, '27.2', 'compact'));
	assert.ok('unsupported' in barsPlan({ ...phone, browser: 'wkwebview' }, '27.2', 'top'));
	assert.equal(barEdge('compact'), 'bottom');
	assert.equal(barEdge('top'), 'top');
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

test('without a configured position nothing is said about the bar', () => {
	const pad = { ...phone, family: 'tablet' as const, device: 'iPad (A16)', version: '26.0' };
	assert.equal(describeScreen(pad, { text: 1, dark: false, turned: false }), 'portrait, text large, light');
});

test('a Stage Manager listed for an iPad without it fails naming the iPad and the list to fix', () => {
	assert.equal(
		noStageManager('iPad Air (5th generation)', '17.5', 'Control Center').message,
		'Stage Manager listed for iPad Air (5th generation) on 17.5 but Control Center has no control: fix versions.ts'
	);
});
