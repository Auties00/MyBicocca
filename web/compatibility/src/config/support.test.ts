import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
	buildTargets,
	COVERAGE,
	coverage,
	DRIVEN_FROM,
	FROZEN,
	lowest,
	OLD_BROWSERS,
	old,
	oldestSamsung,
	oldReleases,
	SAMSUNG_CHROMIUM,
	type Snapshot,
	shares,
	snapshot,
	snapshotAge
} from './support.ts';

test('the web app is built for the browsers browser-support.json declares', () => {
	const vite = readFileSync(new URL('../../../web-app/vite.config.ts', import.meta.url), 'utf8');
	// Vite reads the file itself: no second list of targets may creep back in.
	assert.match(vite, /target: JSON\.parse\(readFileSync\(new URL\('browser-support\.json'/);
	assert.doesNotMatch(vite, /target:\s*\[/);
	assert.ok(buildTargets.length);
});

test('the lowest supported releases come from browser-support.json', () => {
	const file = JSON.parse(
		readFileSync(new URL('../../../web-app/browser-support.json', import.meta.url), 'utf8')
	) as { targets: string[] };
	const of = (engine: string) => {
		const target = file.targets.find((t) => new RegExp(`^${engine}[\\d.]+$`).test(t));
		assert.ok(target, engine);
		return target.slice(engine.length);
	};
	assert.deepEqual(lowest, {
		chrome: parseInt(of('chrome')),
		msedge: parseInt(of('edge')),
		firefox: parseInt(of('firefox')),
		safari: of('safari')
	});
	assert.deepEqual(buildTargets, file.targets);
});

test('every browser keeps its lowest testable release and every frozen one', () => {
	for (const browser of OLD_BROWSERS) {
		const picked = oldReleases(browser);
		const floor = Math.max(lowest[browser], DRIVEN_FROM[browser]);
		assert.equal(picked[0].version, floor, browser);
		assert.equal(picked[0].why, 'lowest', browser);
		for (const version of FROZEN[browser])
			if (version >= floor)
				assert.ok(
					picked.some((p) => p.version === version),
					`${browser} ${version}`
				);
	}
	assert.deepEqual(FROZEN.chrome, [109, 116, 128, 138]);
	assert.deepEqual(FROZEN.firefox, [115, 128, 140, 153]);
});

test('the picked releases cover 95% of Italian traffic, with no release to spare', () => {
	for (const browser of OLD_BROWSERS) {
		const picked = oldReleases(browser);
		const versions = picked.map((p) => p.version);
		assert.ok(coverage(browser, versions) >= COVERAGE, browser);
		// The traffic picks are needed: without the smallest of them, coverage falls short.
		const traffic = picked.filter((p) => p.why === 'traffic');
		if (!traffic.length) continue;
		const share = shares(browser);
		const smallest = traffic.reduce((a, b) =>
			(share.get(a.version) ?? 0) <= (share.get(b.version) ?? 0) ? a : b
		);
		const without = versions.filter((v) => v !== smallest.version);
		assert.ok(coverage(browser, without) < COVERAGE, `${browser} ${smallest.version} is spare`);
	}
});

test('no old release is the current stable, a pre-release, or below what can be driven', () => {
	for (const { browser, version } of old) {
		assert.ok(version < snapshot.stable[browser], `${browser} ${version}`);
		assert.ok(version >= Math.max(lowest[browser], DRIVEN_FROM[browser]), `${browser} ${version}`);
	}
	assert.equal(new Set(old.map((o) => o.browser + o.version)).size, old.length);
});

test('the rules on a made-up month: lowest, frozen, then the largest shares', () => {
	const month: Snapshot = {
		source: 'https://gs.statcounter.com/',
		region: 'IT',
		platform: 'desktop',
		month: '2026-01',
		fetched: '2026-02-01',
		stable: { chrome: 200, firefox: 200, msedge: 200 },
		share: {
			'Chrome 200.0': 50,
			'Chrome 199.0': 30,
			'Chrome 198.0': 10,
			'Chrome 150.0': 6,
			'Chrome 120.0': 2,
			'Chrome 201.0': 40,
			'Chrome 80.0': 30,
			'Chrome for Android': 9,
			'Firefox 200.0': 1,
			'Edge 200': 1
		}
	};
	const picked = oldReleases('chrome', month).map((p) => `${p.version} ${p.why}`);
	// 91 is the lowest; the frozen ones hold no share here; 199, 198 and 150 reach 96 of 98 (98%).
	assert.deepEqual(picked, [
		'91 lowest',
		'109 frozen',
		'116 frozen',
		'128 frozen',
		'138 frozen',
		'150 traffic',
		'198 traffic',
		'199 traffic'
	]);
	// Releases below the lowest supported and pre-releases count neither way.
	assert.equal(
		coverage(
			'chrome',
			picked.map((p) => parseInt(p)),
			month
		),
		96 / 98
	);
	assert.equal(shares('chrome', month).get(80), 30);
	assert.equal(shares('chrome', month).has(NaN), false);
});

test('the snapshot is a month of Italian desktop traffic with a stable release per browser', () => {
	assert.equal(snapshot.region, 'IT');
	for (const browser of OLD_BROWSERS) {
		const share = shares(browser);
		assert.ok(share.size > 5, browser);
		assert.ok(share.has(snapshot.stable[browser]), `${browser} ${snapshot.stable[browser]}`);
	}
	assert.equal(snapshotAge(Date.parse(snapshot.fetched) + 3 * 86_400_000), 3);
});

test('the oldest Samsung Internet is the first on a Chromium the app supports', () => {
	const samsung = oldestSamsung();
	assert.ok(SAMSUNG_CHROMIUM[samsung] >= lowest.chrome);
	assert.ok(SAMSUNG_CHROMIUM[samsung - 1] < lowest.chrome);
});
