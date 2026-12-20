import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	barEdge,
	barsPlan,
	cameraSchemaOk,
	capsuleLayout,
	defaultsEqual,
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
		size: 5430783739
	});
	assert.deepEqual(runtimeSource('15.4'), {
		kind: 'package',
		url: 'https://devimages-cdn.apple.com/downloads/xcode/simulators/com.apple.pkg.iPhoneSimulatorSDK15_4-15.4.1.1650505652.dmg',
		size: 5425406116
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

test('window modes per iPadOS version', () => {
	assert.deepEqual(windowModes('15.5'), ['full', 'split-half', 'split-third', 'slide-over']);
	assert.deepEqual(windowModes('18.7'), ['full', 'split-half', 'split-third', 'slide-over', 'stage-manager']);
	assert.deepEqual(windowModes('26.0'), ['full', 'ipados-windows', 'stage-manager']);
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
	assert.equal(windowFits('full', screen, screen), true);
	assert.equal(windowFits('full', { width: 507, height: 1366 }, screen), false);
	assert.equal(windowFits('split-half', { width: 507, height: 1366 }, screen), true);
	assert.equal(windowFits('split-third', { width: 320, height: 1366 }, screen), true);
	assert.equal(windowFits('split-third', { width: 507, height: 1366 }, screen), false);
	assert.equal(windowFits('slide-over', { width: 320, height: 1300 }, screen), true);
	assert.equal(windowFits('stage-manager', { width: 800, height: 1000 }, screen), true);
	assert.equal(windowFits('ipados-windows', screen, screen), false);
});
