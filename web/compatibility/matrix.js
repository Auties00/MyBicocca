import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const targets = [];
for (const runner of [
	'windows-2022',
	'windows-2025',
	'ubuntu-22.04',
	'ubuntu-24.04',
	'ubuntu-26.04',
	'macos-15',
	'macos-26'
]) {
	const browsers = ['chrome', 'firefox'];
	if (!runner.startsWith('ubuntu')) browsers.push('msedge');
	if (runner.startsWith('macos')) browsers.push('safari');
	for (const browser of browsers)
		targets.push({ kind: 'desktop', runner, browser, id: runner + '-' + browser });
}
for (const browser of ['chromium', 'firefox', 'webkit']) {
	for (let shard = 0; shard < 4; shard++)
		targets.push({
			kind: 'sweep',
			runner: 'ubuntu-24.04',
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
