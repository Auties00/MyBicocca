import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeBoot, foreignSimulators, notNeeded, readLoadOff, settle, settled, takeLoadOff, writeLoadOff, type Load } from './loadOff.ts';

test("the simulator's services no page test needs are told by their labels; search, the wallpaper, the browser's and the system's never", () => {
	const listed = [
		'PID\tStatus\tLabel',
		'412\t0\tcom.apple.spotlightknowledged',
		'-\t0\tcom.apple.searchd',
		'418\t0\tcom.apple.photoanalysisd',
		'420\t0\tcom.apple.mediaanalysisd',
		'-\t0\tcom.apple.newsd',
		'433\t0\tcom.apple.assistantd',
		'434\t0\tcom.apple.siriknowledged',
		'440\t0\tcom.apple.chronod',
		'441\t0\tcom.apple.suggestd',
		'450\t0\tcom.apple.biomed',
		// Kept: Safari, WebKit, the screen, the keyboard, XCTest, the network, accessibility.
		'500\t0\tcom.apple.mobilesafari',
		'501\t0\tcom.apple.WebKit.WebContent',
		'502\t0\tcom.apple.backboardd',
		'503\t0\tcom.apple.SpringBoard',
		'504\t0\tcom.apple.kbd',
		'505\t0\tcom.apple.testmanagerd',
		'506\t0\tcom.apple.nsurlsessiond',
		'507\t0\tcom.apple.accessibility.AXVisualSupportAgent',
		// Its label names Siri, and the keyboard too: kept.
		'508\t0\tcom.apple.siri.keyboard.suggestions',
		// Search (Settings' own search), the wallpaper and posters, Face ID's daemon: kept.
		'509\t0\tcom.apple.biometrickitd',
		'510\t0\tcom.apple.PosterBoard',
		'511\t0\tcom.apple.biomesyncd',
		''
	].join('\n');
	assert.deepEqual(notNeeded(listed), [
		'com.apple.photoanalysisd',
		'com.apple.mediaanalysisd',
		'com.apple.newsd',
		'com.apple.assistantd',
		'com.apple.siriknowledged',
		'com.apple.chronod',
		'com.apple.suggestd',
		'com.apple.biomed',
		'com.apple.biomesyncd'
	]);
	assert.deepEqual(notNeeded(''), []);
});

test('the machine is let settle: twice its cores at most, a bound otherwise, and what it saw is said', async () => {
	const at = (load: number, freeGb = 0.5): Load => ({ load, cores: 3, freeGb });
	assert.equal(settled(at(6)), true);
	assert.equal(settled(at(6.1)), false);
	const loads = [at(487, 0.07), at(120, 0.2), at(30, 0.4), at(5, 0.9)];
	assert.equal(await settle(() => loads.shift() ?? at(5, 0.9), 1000, 1), 'settled after 0.0 min: from load 487 on 3 cores, 0.07 GB free to load 5 on 3 cores, 0.90 GB free');
	assert.match(await settle(() => at(400, 0.05), 30, 5), /^not settled after 0\.0 min: from load 400 on 3 cores, 0\.05 GB free to load 400 on 3 cores, 0\.05 GB free$/);
});

test('taking the load off never stops a start: what could not be done is said, and the run goes on', async () => {
	const listed = 'PID\tStatus\tLabel\n1\t0\tcom.apple.photoanalysisd\n2\t0\tcom.apple.newsd\n3\t0\tcom.apple.mobilesafari\n';
	const asked: string[] = [];
	const lines = await takeLoadOff(
		async () => listed,
		async (label) => {
			asked.push(label);
			if (label === 'com.apple.newsd') throw Error('Could not find service "com.apple.newsd" in domain');
		},
		async () => 'not settled after 8.0 min: from load 487 on 3 cores, 0.07 GB free to load 40 on 3 cores, 0.30 GB free'
	);
	assert.deepEqual(asked, ['com.apple.photoanalysisd', 'com.apple.newsd'], 'Safari is never asked');
	assert.deepEqual(lines, [
		"The simulator's services no page test needs, stopped: 1 (com.apple.photoanalysisd); not stopped: com.apple.newsd",
		'The machine not settled after 8.0 min: from load 487 on 3 cores, 0.07 GB free to load 40 on 3 cores, 0.30 GB free'
	]);
	const failing = await takeLoadOff(
		() => Promise.reject(Error('simctl spawn failed\nmore')),
		() => assert.fail('nothing to stop'),
		() => Promise.reject(Error('no load to read'))
	);
	assert.deepEqual(failing, ["The simulator's services could not be listed, none stopped: simctl spawn failed", 'The machine was not let settle: no load to read']);
});

test('what was taken off reaches the report through the results, from provisioning to the device', () => {
	const results = mkdtempSync(join(tmpdir(), 'load-off-'));
	assert.deepEqual(readLoadOff('ios-27.0-phone-3-part1', results), []);
	writeLoadOff('ios-27.0-phone-3-part1', ['a', 'b'], results);
	assert.deepEqual(readLoadOff('ios-27.0-phone-3-part1', results), ['a', 'b']);
});

test('before an iOS 27 boot, no other simulator is left and the machine has settled, a bound otherwise', async () => {
	const own = '0A55F23A-5A34-48E1-BF31-1ACA7A089FF1';
	const old = '11111111-2222-3333-4444-555555555555';
	const ps = (udids: string[]) =>
		['/usr/libexec/logd', ...udids.map((u) => `/Library/Developer/CoreSimulator/Volumes/iOS_23A/Library/Developer/CoreSimulator/Profiles/Runtimes/iOS 27.0.simruntime/Contents/Resources/RuntimeRoot/usr/libexec/backboardd -- /Users/runner/Library/Developer/CoreSimulator/Devices/${u}/data`)].join('\n');
	assert.deepEqual(foreignSimulators(ps([own, old, old]), own), [old]);
	assert.deepEqual(foreignSimulators(ps([own.toLowerCase()]), own), []);
	const at = (load: number, freeGb = 0.5): Load => ({ load, cores: 3, freeGb });
	// The old one goes, the load comes down: the boot waits for both.
	const answers = [ps([old]), ps([old]), ps([])];
	const loads = [at(200), at(40), at(5, 1.7)];
	assert.equal(await beforeBoot(own, async () => answers.shift() ?? ps([]), () => loads.shift() ?? at(5, 1.7), 1000, 1), 'Before the boot, after 0.0 min: no other simulator left, load 5 on 3 cores, 1.70 GB free');
	// Neither within the bound: said, and the boot goes on; a ps that fails is no simulator.
	assert.equal(await beforeBoot(own, async () => ps([old]), () => at(300), 20, 5), 'Before the boot, after 0.0 min: 1 other simulator still running, load 300 on 3 cores, 0.50 GB free: booted all the same');
	// A ps that fails is no "none": said, and waited out.
	assert.equal(await beforeBoot(own, () => Promise.reject(Error('no ps')), () => at(1), 20, 5), 'Before the boot, after 0.0 min: the other simulators could not be listed, load 1 on 3 cores, 0.50 GB free: booted all the same');
	// No other simulator, the load alone coming down: waited for too.
	const falling = [at(200), at(40), at(5)];
	let looks = 0;
	assert.equal(await beforeBoot(own, async () => (looks++, ps([])), () => falling.shift() ?? at(5), 1000, 1), 'Before the boot, after 0.0 min: no other simulator left, load 5 on 3 cores, 0.50 GB free');
	assert.equal(looks, 3);
});
