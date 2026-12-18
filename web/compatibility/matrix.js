import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const targets = [];
// Windows 11 is the consumer system. The other two are the servers built from Windows 10 and 11.
for (const runner of [
	'windows-2022',
	'windows-2025',
	'windows-11-arm',
	'ubuntu-22.04',
	'ubuntu-24.04',
	'ubuntu-26.04',
	'macos-15',
	'macos-26'
]) {
	const browsers = ['chrome', 'firefox', 'msedge'];
	if (runner.startsWith('macos')) browsers.push('safari');
	for (const browser of browsers)
		targets.push({
			kind: 'desktop',
			runner,
			browser,
			id: runner + '-' + browser,
			// One of each engine also pictures every page, to show a person what a change looks like.
			pictures: ['ubuntu-24.04-chrome', 'ubuntu-24.04-firefox', 'macos-26-safari'].includes(
				runner + '-' + browser
			)
		});
}
// What Android 12 to 15 shipped with, and Firefox's long-term releases: students do not all update.
for (const [browser, old] of [
	['chrome', '91'],
	['chrome', '100'],
	['chrome', '120'],
	['chrome', '124'],
	['firefox', '115'],
	['firefox', '128'],
	['firefox', '140']
])
	targets.push({ kind: 'old', runner: 'ubuntu-24.04', browser, old, id: browser + '-' + old });
// Every page at each width from 320 to 3840 pixels.
for (const [browser, runner] of [
	['chrome', 'ubuntu-24.04'],
	['firefox', 'ubuntu-24.04'],
	['safari', 'macos-26']
]) {
	for (let shard = 0; shard < 4; shard++)
		targets.push({
			kind: 'sweep',
			runner,
			browser,
			shard,
			count: 4,
			id: 'widths-' + browser + '-' + shard
		});
}

for (const [version, phone, large, tablet, pro] of [
	[
		'15.5',
		'iPhone 13',
		'iPhone 13 Pro Max',
		'iPad (9th generation)',
		'iPad Pro (12.9-inch) (5th generation)'
	],
	[
		'16.4',
		'iPhone 14',
		'iPhone 14 Pro Max',
		'iPad (10th generation)',
		'iPad Pro (12.9-inch) (6th generation)'
	],
	[
		'17.5',
		'iPhone 15',
		'iPhone 15 Pro Max',
		'iPad Air (5th generation)',
		'iPad Pro (12.9-inch) (6th generation)'
	],
	['18.5', 'iPhone 16', 'iPhone 16 Pro Max', 'iPad (10th generation)', 'iPad Pro 13-inch (M4)'],
	['26.5', 'iPhone 17', 'iPhone 17 Pro Max', 'iPad (A16)', 'iPad Pro 13-inch (M5)'],
	['27.2', 'iPhone 17', 'iPhone 18 Pro Max', 'iPad (A16)', 'iPad Pro 13-inch (M5)']
]) {
	const runner = version.startsWith('27')
		? 'xcode-27'
		: version.startsWith('26')
			? 'macos-26'
			: 'macos-15';
	const compact = runner === 'macos-15' ? 'iPhone SE (3rd generation)' : 'iPhone 17e';
	for (const [family, devices] of [
		['phone', [compact, phone, large]],
		['tablet', [tablet, pro]]
	]) {
		targets.push({ kind: 'ios', runner, version, devices, id: 'ios-' + version + '-' + family });
	}
}
for (const api of ['31', '32', '33', '34', '35', '36', '37.0']) {
	for (const family of ['phone', 'tablet', 'foldable']) {
		for (const browser of ['chrome', 'firefox'])
			targets.push({
				kind: 'android',
				browser,
				runner: 'ubuntu-24.04',
				api,
				family,
				id: 'android-' + api + '-' + family + '-' + browser
			});
	}
}
// Start expensive boots early, interleaving device families with quick desktop feedback.
const priority = [
	'ios-18.5-phone',
	'android-34-phone-chrome',
	'android-34-phone-firefox',
	'ios-15.5-tablet',
	'android-31-tablet-chrome',
	'macos-15-safari',
	'windows-2022-firefox',
	'ios-27.2-tablet',
	'android-37.0-foldable-firefox'
];
const rank = (t) => (priority.includes(t.id) ? priority.indexOf(t.id) : priority.length);
targets.sort((a, b) => rank(a) - rank(b));
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	appendFileSync(
		process.env.GITHUB_OUTPUT,
		'matrix=' + JSON.stringify({ include: targets }) + '\n'
	);
}
