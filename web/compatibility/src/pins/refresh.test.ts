import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Lock } from '../devices/desktop/releases.ts';
import {
	apkMirrorApp,
	chromedriverMilestones,
	CHROMEDRIVER_BEHIND,
	durationsUpdate,
	latestOnApkMirror,
	lockAdditions
} from './refresh.ts';

const HASH = 'a'.repeat(64);

test('the chromedriver window covers the milestones Brave, Vivaldi and Opera may be on', () => {
	const published = new Set([150, 151, 152, 153, 154, 155, 156, 157, 158, 159, 161]);
	assert.deepEqual(chromedriverMilestones({ stable: 159, beta: 161 }, published), [153, 154, 155, 156, 157, 158, 159, 161]);
	assert.equal(159 - CHROMEDRIVER_BEHIND, 153);
	assert.deepEqual(chromedriverMilestones({ stable: 159, beta: 159 }, published, [151, 170]), [151, 153, 154, 155, 156, 157, 158, 159]);
});

test('what lock.ts added is reported per release', () => {
	const release = (version: string) => ({ version, driver: { source: 'chromedriver' as const, buildId: version, sha256: HASH } });
	const chrome = { ...release('133.0.3'), browser: { source: 'chrome' as const, buildId: '133.0.3', sha256: HASH } };
	const before: Lock = { linux: { chromedriver: { '159': release('159.0.1') } } };
	const after: Lock = {
		linux: { chromedriver: { '159': release('159.0.1'), '161': release('161.0.2') }, chrome: { '133': chrome } }
	};
	assert.deepEqual(lockAdditions(before, after), ['chromedriver 161: 161.0.2', 'chrome 133: 133.0.3']);
	assert.deepEqual(lockAdditions(after, after), []);
	assert.deepEqual(lockAdditions(before, { linux: { chromedriver: { '159': release('159.0.9') } } }), ['chromedriver 159: re-pinned as 159.0.9']);
});

test("APKMirror's newest stable release is read from its app page", () => {
	const app = apkMirrorApp(
		'https://www.apkmirror.com/apk/microsoft-corporation/microsoft-edge/microsoft-edge-159-0-4402-56-release/microsoft-edge-159-0-4402-56-android-apk-download/'
	);
	assert.equal(app, 'microsoft-corporation/microsoft-edge');
	const listing = [
		`<a href="/apk/${app}/microsoft-edge-158-0-4370-61-release/">`,
		`<a href="/apk/${app}/microsoft-edge-159-0-4402-56-release/">`,
		`<a href="/apk/${app}/microsoft-edge-160-0-4420-1-beta-release/">`,
		`<a href="/apk/${app}/microsoft-edge-1000-0-0-1-release/x">`,
		'<a href="/apk/other/app/app-999-0-release/">'
	].join('\n');
	assert.equal(latestOnApkMirror(listing, app), '159.0.4402.56');
	assert.equal(latestOnApkMirror('', app), undefined);
	assert.throws(() => apkMirrorApp('https://example.com/x'), /Not an APKMirror page/);
});

test("main's measured durations replace older ones, checked by the schema", () => {
	const measured = (at: string, minutes: Record<string, number>) =>
		JSON.stringify({ measured: at, run: 'https://github.com/o/r/actions/runs/1', minutes });
	const next = measured('2026-12-19T10:00:00Z', { 'desktop-chrome': 42.5, 'ios-safari-27-2': 180 });
	const first = durationsUpdate(next, undefined);
	assert.equal(first.line, 'durations.json: 2 targets measured 2026-12-19T10:00:00Z (https://github.com/o/r/actions/runs/1)');
	assert.deepEqual(JSON.parse(first.content!), JSON.parse(next));
	assert.ok(first.content!.endsWith('}\n') && first.content!.includes('\n\t"measured"'), 'written as publish writes it');
	assert.ok(durationsUpdate(next, measured('2026-12-12T10:00:00Z', { 'desktop-chrome': 40 })).content, 'a newer measurement is taken');
	const same = durationsUpdate(next, next);
	assert.equal(same.content, undefined, 'the same run is not written again');
	assert.match(same.line, /nothing newer on main/);
	assert.equal(durationsUpdate(measured('2026-12-01T10:00:00Z', {}), next).content, undefined, 'an older run never replaces a newer one');
	assert.throws(() => durationsUpdate(measured('2026-12-19T10:00:00Z', { 'desktop-chrome': -1 }), undefined), /Durations schema/);
	assert.throws(() => durationsUpdate('{"minutes":{}}', undefined), /Durations schema/);
	assert.throws(() => durationsUpdate('not json', undefined), SyntaxError);
});
