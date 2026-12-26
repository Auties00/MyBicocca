import assert from 'node:assert/strict';
import { test } from 'node:test';
import { armClick, clicked } from './clicked.ts';
import { DeviceDied } from './device.ts';
import type { PressSeen } from '../page/press.ts';

const what = { css: 'main button', text: 'Avanti' };
const none: PressSeen = { doc: 'a', down: null, up: null, cancelled: false, click: null, prevented: false, held: 0 };
const up: PressSeen = { ...none, down: 'BUTTON "Avanti"', up: 'BUTTON "Avanti"' };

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

test('a press the browser cancelled, or whose click never came, fails at that step', async () => {
	await assert.rejects(clicked(device([{ ...up, up: null, cancelled: true }]), what, 'a'), /main button "Avanti": the browser cancelled the press \(finger down on BUTTON "Avanti", up on nothing\): no click/);
	await assert.rejects(clicked(device([up]), what, 'a', { wait: 200 }), /main button "Avanti": no click reached the page in 0.2 s after the finger was up, the page idle \(finger down on BUTTON "Avanti", up on BUTTON "Avanti"\)/);
	await assert.rejects(clicked(device([none]), what, 'a', { busyWait: 100 }), /main button "Avanti": the finger never reached the page in 0.1 s \(finger down on nothing, up on nothing\)/);
});

test('a device that died is not taken for a page that went', async () => {
	await assert.rejects(clicked(device([new DeviceDied('gone')]), what, 'a'), DeviceDied);
	await assert.rejects(armClick({ call: (async () => Promise.reject(new DeviceDied('gone'))) as never }), DeviceDied);
	assert.equal(await armClick({ call: (async () => Promise.reject(Error('not now'))) as never }), null);
});
