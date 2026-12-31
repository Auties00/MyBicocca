import assert from 'node:assert/strict';
import test from 'node:test';
import { keptScheme, schemeSeen } from './keptScheme.ts';

const FIREFOX = 'org.mozilla.firefox';
/** A configuration as Android 14 writes it (CI run 52899434703), light or dark. */
const config = (dark: boolean) =>
	`{1.0 310mcc260mnc [it_IT] ldltr sw360dp w360dp h555dp 320dpi nrml port${dark ? ' night' : ''} finger qwerty/v/v -nav/h winConfig={ mBounds=Rect(0, 0 - 720, 1280) mRotation=ROTATION_0} as.8 s.347 fontWeightAdjustment=0}`;
const task = (activity: string, told: boolean, drawn?: boolean) => `TASK ${activity.split('/')[0]} id=9 userId=0 displayId=0(type=INTERNAL)
  ACTIVITY ${activity} 8bdfddb pid=7489 userId=0 uid=10193 displayId=0(type=INTERNAL)
    Local Activity a6415f6 State:
      mResumed=true mStopped=false mFinished=false
      mCurrentConfig=${config(told)}
    ViewRoot:
      mLastReportedMergedConfiguration={mGlobalConfig=${config(told)} mOverrideConfig=${config(told)}}
${drawn === undefined ? '' : `      mLastConfigurationFromResources=${config(drawn)}\n`}`;
const launcher = (told: boolean, drawn: boolean) => task('com.google.android.apps.nexuslauncher/.NexusLauncherActivity', told, drawn);
const home = `${FIREFOX}/org.mozilla.fenix.HomeActivity`;

test("Firefox kept the old scheme: Android told its window the new one, and it draws with the other", () => {
	assert.equal(keptScheme(launcher(true, true) + task(home, true, false), FIREFOX, true), true);
	assert.equal(keptScheme(launcher(false, false) + task(home, false, true), FIREFOX, false), true);
});

test('any other window is not taken for it', () => {
	assert.equal(keptScheme(task(home, true, true), FIREFOX, true), false, 'it follows: the page is what fails');
	assert.equal(keptScheme(task(home, false, false), FIREFOX, true), false, 'Android never told it');
	assert.equal(keptScheme(launcher(true, false) + task(home, true, true), FIREFOX, true), false, "another app's window");
	assert.equal(keptScheme(launcher(true, false), FIREFOX, true), false, 'no window of Firefox');
	assert.equal(keptScheme(task(home, true), FIREFOX, true), false, 'an Android that does not write what is drawn with');
	assert.equal(keptScheme('', FIREFOX, true), false, 'no dump');
});

/** The device's wait with what the page sees at each look; what happened. */
async function waited(sees: (string | undefined)[], kept: boolean) {
	const looks = [...sees];
	const notes: string[] = [];
	let starts = 0;
	const missed = await schemeSeen({
		sees: async () => looks.shift(),
		kept: async () => kept,
		startAgain: async () => void starts++,
		note: (line) => notes.push(line)
	});
	return { missed, starts, notes: notes.length, left: looks.length };
}

test('Firefox is started again only where it kept the old scheme, once, and that is said', async () => {
	assert.deepEqual(await waited([undefined], true), { missed: undefined, starts: 0, notes: 0, left: 0 }, 'seen: nothing more');
	assert.deepEqual(await waited(['light', undefined], true), { missed: undefined, starts: 1, notes: 1, left: 0 }, 'seen after the start');
	assert.deepEqual(await waited(['light', 'light', undefined], true), { missed: 'light', starts: 1, notes: 1, left: 1 }, 'once only');
	assert.deepEqual(await waited(['light', undefined], false), { missed: 'light', starts: 0, notes: 0, left: 1 }, 'not Firefox: as it is');
});
