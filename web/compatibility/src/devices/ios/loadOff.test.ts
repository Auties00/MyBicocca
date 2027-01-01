import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'plist';
import { beforeBoot, foreignSimulators, readLoadOff, settle, settled, switchOff, writeLoadOff, type Load } from './loadOff.ts';

test('what no page test needs is switched off before the first boot; search, the wallpaper, the browser and the system never', () => {
	const dir = mkdtempSync(join(tmpdir(), 'switch-off-'));
	const daemons = join(dir, 'System/Library/LaunchDaemons');
	mkdirSync(daemons, { recursive: true });
	const off = ['photoanalysisd', 'mediaanalysisd', 'newsd', 'siriknowledged', 'chronod', 'suggestd', 'biomed', 'biomesyncd', 'healthd', 'passd'];
	const kept = [
		'mobilesafari', 'WebKit.WebContent', 'backboardd', 'SpringBoard', 'kbd', 'testmanagerd', 'nsurlsessiond', 'accessibility.AXVisualSupportAgent',
		// Its label names Siri, and the keyboard too.
		'siri.keyboard.suggestions',
		'searchd', 'spotlightknowledged', 'assistantd', 'biometrickitd', 'PosterBoard', 'gamed'
	];
	for (const label of [...off, ...kept]) writeFileSync(join(daemons, `com.apple.${label}.plist`), '');
	const store = join(dir, 'store');
	assert.match(switchOff('udid', dir, store), /: 10 of 25 services \(/);
	const written = readFileSync(join(store, 'disabled.plist'), 'utf8');
	assert.deepEqual(parse(written), Object.fromEntries(off.map((label) => [`com.apple.${label}`, true])));
	// Its launchd has added to it since: left as it is.
	writeFileSync(join(store, 'disabled.plist'), 'its own');
	switchOff('udid', dir, store);
	assert.equal(readFileSync(join(store, 'disabled.plist'), 'utf8'), 'its own');
});

test('the machine is let settle: twice its cores at most, a bound otherwise, and what it saw is said', async () => {
	const at = (load: number, freeGb = 0.5): Load => ({ load, cores: 3, freeGb });
	assert.equal(settled(at(6)), true);
	assert.equal(settled(at(6.1)), false);
	const loads = [at(487, 0.07), at(120, 0.2), at(30, 0.4), at(5, 0.9)];
	assert.equal(await settle(() => loads.shift() ?? at(5, 0.9), 1000, 1), 'settled after 0.0 min: from load 487 on 3 cores, 0.07 GB free to load 5 on 3 cores, 0.90 GB free');
	assert.match(await settle(() => at(400, 0.05), 30, 5), /^not settled after 0\.0 min: from load 400 on 3 cores, 0\.05 GB free to load 400 on 3 cores, 0\.05 GB free$/);
});

test('what was taken off reaches the report through the results, from provisioning to the device', () => {
	const results = mkdtempSync(join(tmpdir(), 'load-off-'));
	assert.deepEqual(readLoadOff('ios-27.0-phone-3-part1', results), []);
	writeLoadOff('ios-27.0-phone-3-part1', ['a', 'b'], results);
	assert.deepEqual(readLoadOff('ios-27.0-phone-3-part1', results), ['a', 'b']);
});

test('before a heavy release’s boot, no other simulator is left and the machine has settled, a bound otherwise', async () => {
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
