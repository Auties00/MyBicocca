import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ANDROID_LOCK, parseAndroidLock, type AndroidLock } from './pins.ts';

/** The refusal of the lockfile with one thing in it changed. */
function refusal(change: (lock: AndroidLock) => void): string {
	const lock = structuredClone(ANDROID_LOCK);
	change(lock);
	try {
		parseAndroidLock(JSON.stringify(lock));
	} catch (error) {
		return String(error);
	}
	return 'accepted';
}

test('the Android lockfile: what a person may mistype is refused, naming the entry', () => {
	assert.equal(refusal(() => {}), 'accepted');
	const refused: [string, RegExp, (lock: AndroidLock) => void][] = [
		['a hash cut short', /at firefox\.115\.sha256/, (lock) => (lock.firefox['115'].sha256 = lock.firefox['115'].sha256.slice(1))],
		['an address without TLS', /opera\.source\.url/, (lock) => (lock.opera.source = { kind: 'direct', url: 'http://get.geo.opera.com/x.apk' })],
		["APKMirror's page of a release, not of one of its variants", /chrome\.source\.page/, (lock) => (lock.chrome.source = { kind: 'apkmirror', page: 'https://www.apkmirror.com/apk/google-inc/chrome/' })],
		['a source of no known kind', /testdpc\.source/, (lock) => Object.assign(lock.testdpc.source, { kind: 'play' })],
		['a field nobody reads', /minAPI/, (lock) => Object.assign(lock.chrome, { minAPI: 29 })],
		['a folder in a file name', /geckodriver.*file/, (lock) => (lock.geckodriver['0.35.0'].file = '../x.tar.gz')]
	];
	for (const [what, named, change] of refused) assert.match(refusal(change), named, what);
});
