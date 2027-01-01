import '../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { armClick, clicked, ClickedElsewhere, pressEnded } from './clicked.ts';
import { DeviceDied } from './device.ts';
import type { PressSeen } from '../page/press.ts';

const what = { css: 'main button', text: 'Avanti' };
const none: PressSeen = { doc: 'a', down: null, downOnControl: null, up: null, cancelled: false, click: null, away: null, stillFor: 5000, movedAfter: null, twoPlaces: null, prevented: false, held: 0 };
const up: PressSeen = { ...none, down: 'BUTTON "Avanti"', downOnControl: true, up: 'BUTTON "Avanti"' };

/** A device whose page answers `pressSeen` with each of `answers` in turn, the last one from then on. */
function device(answers: (PressSeen | null | Error | { lateBy: number; then: Error })[]) {
	let asked = 0;
	return {
		get asked() {
			return asked;
		},
		call: (async (name: string) => {
			if (name === 'pressArm') return 'a';
			const answer = answers[Math.min(asked++, answers.length - 1)];
			if (answer instanceof Error) throw answer;
			if (answer && 'lateBy' in answer) {
				await new Promise((done) => setTimeout(done, answer.lateBy));
				throw answer.then;
			}
			return answer;
		}) as never
	};
}

test('a tap the browser took for itself, no finger on the page, ends early as taken; else as before', async () => {
	// Safari brought its folded bars back with the tap: said after the click's own time, not after 20 s.
	let asked = 0;
	const away = async () => (asked++, "the page's visible height changed (844 px, then 722): Safari's bars or the keyboard");
	const started = Date.now();
	const ended = await pressEnded(device([none]), what, 'a', { wait: 100, busyWait: 5000, away });
	assert.ok(ended.kind === 'taken' && /the finger never reached the page: the page's visible height changed/.test(ended.why), JSON.stringify(ended));
	assert.ok(Date.now() - started < 2000, 'ended at the click\'s time');
	assert.equal(asked, 1);
	// Nothing of the browser's: the long wait and its words, as before.
	await assert.rejects(clicked(device([none]), what, 'a', { wait: 100, busyWait: 300, away: async () => undefined }), /the finger never reached the page in 0.3 s/);
	// A finger that did reach the page is never asked about.
	let never = 0;
	await assert.rejects(clicked(device([up]), what, 'a', { wait: 100, busyWait: 5000, away: async () => (never++, 'moved') }), /no click reached the page in 0.1 s after the finger was up/);
	assert.equal(never, 0);
	// Not asked before the click's own time: a finger that comes after half of it is pressed once, and that is all.
	let early = 0;
	const half = device([none, none, none, none, none, { ...up, click: 'BUTTON "Avanti"' }]);
	assert.equal(await clicked(half, what, 'a', { wait: 1000, busyWait: 5000, away: async () => (early++, 'moved') }), undefined);
	assert.equal(early, 0, 'not asked within the click\'s time');
	// Nor while the page is held: its tap may still be queued. Held past the click's time, then the finger and the click come.
	let busy = 0;
	const held = { ...none, held: 900 };
	const queued = device([...Array<PressSeen>(8).fill(held), { ...up, click: 'BUTTON "Avanti"' }]);
	assert.match((await clicked(queued, what, 'a', { wait: 100, busyWait: 5000, away: async () => (busy++, 'moved') }))!, /the page busy meanwhile/);
	assert.equal(busy, 0, 'not asked while the page was held');
	// Nor while a finger is down on the page: a long press, its up and click after the click's time.
	let pressed = 0;
	const downOnly = { ...none, down: 'BUTTON "Avanti"', downOnControl: true };
	const long = device([...Array<PressSeen>(8).fill(downOnly), { ...up, click: 'BUTTON "Avanti"' }]);
	assert.equal(await clicked(long, what, 'a', { wait: 100, busyWait: 5000, away: async () => (pressed++, 'moved') }), undefined);
	assert.equal(pressed, 0, 'not asked while a finger was down');
});

test('a page that cannot be asked before a press costs it 5 s', async () => {
	const limits: unknown[] = [];
	const call = (async (_name: string, _args: unknown[], options: { timeout?: number }) => {
		limits.push(options.timeout);
		throw Error('no answer');
	}) as never;
	assert.equal(await armClick({ call }), null);
	assert.deepEqual(limits, [5000]);
});

test('a press ends at its click, also one that comes late', async () => {
	assert.equal(await clicked(device([{ ...up, click: 'BUTTON "Avanti"' }]), what, 'a'), undefined);
	const late = device([up, up, up, { ...up, click: 'BUTTON "Avanti"' }]);
	assert.equal(await clicked(late, what, 'a'), undefined);
	assert.equal(late.asked, 4, 'asked until the click came');
	// The finger's up first seen after the click's own time, the click in the next answer.
	const slow = device([none, none, none, up, { ...up, click: 'BUTTON "Avanti"' }]);
	assert.equal(await clicked(slow, what, 'a', { wait: 1, busyWait: 5000 }), undefined);
	assert.equal(slow.asked, 5);
});

test('a busy page is waited for past the click\u2019s time, and that is said; an idle one is not', async () => {
	const held = { ...up, held: 800 };
	const busy = device([held, held, held, held, held, { ...up, click: 'BUTTON "Avanti"' }]);
	assert.match((await clicked(busy, what, 'a', { wait: 100, busyWait: 5000 }))!, /its click came \d+\.\d s after the press, the page busy meanwhile/);
	// Idle again after being held: the click's time starts anew from then (past it since the finger's up).
	const thenIdle = device([...Array<PressSeen>(10).fill(held), up, up, { ...up, click: 'BUTTON "Avanti"' }]);
	assert.match((await clicked(thenIdle, what, 'a', { wait: 400, busyWait: 5000 }))!, /the page busy meanwhile/);
	// Busy for a moment as its click came, as every page is: nothing to say.
	assert.equal(await clicked(device([held, { ...up, click: 'BUTTON "Avanti"' }]), what, 'a'), undefined);
	await assert.rejects(clicked(device([held, up]), what, 'a', { wait: 100, busyWait: 5000 }), /no click reached the page in 0.1 s after the finger was up, the page idle/);
	await assert.rejects(clicked(device([held]), what, 'a', { wait: 100, busyWait: 300 }), /no click reached the page in 0.3 s after the press, the page busy/);
});

test('a page that gives no answer is busy, not gone; one that throws at once has gone', { timeout: 20_000 }, async () => {
	const quiet = device([{ lateBy: 2100, then: Error('script timeout') }, { ...up, click: 'BUTTON "Avanti"' }]);
	assert.match((await clicked(quiet, what, 'a', { wait: 1000 }))!, /its click came .* the page busy meanwhile/);
	assert.equal(await clicked(device([Error('document unloaded')]), what, 'a'), undefined);
	assert.equal(await clicked(device([Error('__ci is not ready')]), what, 'a'), undefined);
});

test('a press that left the page, or that the page itself kept from clicking, ends without a click', async () => {
	assert.equal(await clicked(device([{ ...none, doc: 'b' }]), what, 'a'), undefined, 'another document');
	assert.equal(await clicked(device([null]), what, 'a'), undefined, 'a document with nothing armed');
	assert.equal(await clicked(device([Error('no such window')]), what, 'a'), undefined, 'the tab closed itself');
	assert.match((await clicked(device([Error('Socket hang up\nat …')]), what, 'a'))!, /could not be asked after the press \(Socket hang up\): its click not waited for further/);
	assert.match((await clicked(device([{ ...up, prevented: true }]), what, 'a'))!, /kept the click from coming itself/);
	assert.match((await clicked(device([]), what, null))!, /could not be asked before the press/);
});

test('a tab that closed itself at its press ends the press, also with the page moving before it: not a click elsewhere', async () => {
	// What the iOS device says of a tab the web inspector lists no more (devices/ios/device.ts, `toWeb`).
	const closed = Error("The tab's window closed: the web inspector lists WEBVIEW_7.2 no more");
	const moving = { ...up, stillFor: 20 };
	for (const answers of [[closed], [up, closed], [moving, closed]]) assert.equal(await clicked(device(answers), what, 'a'), undefined);
	// What a desktop Chromium says of one DevTools lists no more, its browser still answering (desktop/device.ts, `guard`).
	const gone = Error("The tab's window closed: DevTools lists it no more, its browser still answering");
	assert.equal(await clicked(device([up, gone]), what, 'a'), undefined);
});

test('a press the browser cancelled, or whose click never came, fails at that step', async () => {
	assert.equal((await pressEnded(device([{ ...up, up: null, cancelled: true }]), what, 'a')).kind, 'cancelled');
	await assert.rejects(clicked(device([{ ...up, up: null, cancelled: true }]), what, 'a'), /main button "Avanti": the browser cancelled the press \(finger down on BUTTON "Avanti", up on nothing\): no click/);
	await assert.rejects(clicked(device([up]), what, 'a', { wait: 200 }), /main button "Avanti": no click reached the page in 0.2 s after the finger was up, the page idle \(finger down on BUTTON "Avanti", up on BUTTON "Avanti"\)/);
	// The page's sign of a mouseup before the lift goes with it, for the device to judge.
	for (const mouseBeforeUp of [true, false])
		assert.partialDeepStrictEqual(await pressEnded(device([{ ...up, mouseBeforeUp }]), what, 'a', { wait: 100 }), { kind: 'noClick', down: up.down, up: up.up, mouseBeforeUp });
	// Thrown for a device with no explanations of its own, named as the report knows it.
	await assert.rejects(clicked(device([up]), what, 'a', { wait: 100 }), { name: 'NoClick' });
	await assert.rejects(clicked(device([none]), what, 'a', { busyWait: 100 }), /main button "Avanti": the finger never reached the page in 0.1 s \(finger down on nothing, up on nothing\)/);
});

test('a device that died is not taken for a page that went', async () => {
	await assert.rejects(clicked(device([new DeviceDied('gone')]), what, 'a'), DeviceDied);
	// A DevTools connection that closed with the browser: no press made (desktop/device.ts tells the tab that closed itself).
	await assert.rejects(clicked(device([new DeviceDied('CDP connection closed: the tab or its browser is gone')]), what, 'a'), DeviceDied);
	await assert.rejects(armClick({ call: (async () => Promise.reject(new DeviceDied('gone'))) as never }), DeviceDied);
	assert.equal(await armClick({ call: (async () => Promise.reject(Error('not now'))) as never }), null);
});

test("a click that reached something else: the Firefox 122 phone's trace, where the page stood still and moved at the touch, fails", async () => {
	// android-32-phone-firefox-1, CI run 51915312630, layer onboarding-mensa: no scroll for 1.6 s, then back to the top
	// 6 ms before the touch, and the finger meant for "Accedi con UniMiB" came down on the step's text.
	const text = 'p "Accedi direttamente su UniMiB: credenziali di A"';
	const aimed = { css: 'main button', text: 'Accedi con UniMiB' };
	const atTouch: PressSeen = { ...none, down: text, up: text, click: text, away: text, stillFor: 1647, movedAfter: 41, twoPlaces: { scrollY: 50, pageTop: 0 } };
	await assert.rejects(clicked(device([atTouch]), aimed, 'a'), (error: unknown) => {
		assert.ok(!(error instanceof ClickedElsewhere), 'no second press: a student would miss too');
		assert.match(String((error as Error).message), /main button "Accedi con UniMiB": its click reached p "Accedi direttamente su UniMiB: credenziali di A", not the control \(finger down on p "Accedi.*\); the page stood at two places before the press: scrolled 50 px, its visible part at 0 px: the page had not scrolled for 1647 ms and scrolled at the touch, 41 ms after the press was ordered/);
		return true;
	});
	// Still for longer, nothing moving, the click elsewhere all the same: a failure too, said so.
	await assert.rejects(clicked(device([{ ...atTouch, movedAfter: null }]), aimed, 'a'), /, the page not having scrolled for 1647 ms$/);
});

test('a click that reached something else on a page still moving when the press was ordered is pressed once more', async () => {
	const text = 'p "Accedi direttamente su UniMiB: credenziali di A"';
	const aimed = { css: 'main button', text: 'Accedi con UniMiB' };
	const tooSoon: PressSeen = { ...none, down: text, up: text, click: text, away: text, stillFor: 120, movedAfter: 15 };
	await assert.rejects(
		clicked(device([tooSoon]), aimed, 'a'),
		(error: unknown) => error instanceof ClickedElsewhere && /; the page had moved 120 ms before the press$/.test((error as Error).message)
	);
	// The same click on the button itself ends the press as before.
	assert.equal(await clicked(device([{ ...up, click: 'BUTTON "Accedi con UniMiB"' }]), aimed, 'a'), undefined);
});
