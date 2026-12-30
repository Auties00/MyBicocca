import '../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { Target } from '../config/schema.ts';
import type { Device } from '../devices/device.ts';
import { afreshIfStuck, BARS, heightComesBack, KEYBOARD, keysAreHeard, stuck, unheard } from './keyboardStuck.ts';

test('short by a keyboard with none up is Safari stuck; a keyboard up, a little short, or unknown is not', () => {
	// The iPhone of iOS 27.2 after "Back while turned" (another Mac, 29 Dec 2026): 216 of 651 shown.
	assert.equal(stuck({ inner: 651, shown: 216, keyboard: false }), true);
	assert.equal(stuck({ inner: 651, shown: 216, keyboard: true }), false);
	assert.equal(stuck({ inner: 651, shown: 216, keyboard: undefined }), false);
	assert.equal(stuck({ inner: 651, shown: 651, keyboard: false }), false);
	// Safari 26.0's 24 points are another fault, not a keyboard's height.
	assert.equal(stuck({ inner: 651, shown: 627, keyboard: false }), false);
	assert.equal(stuck({ inner: 651, shown: 651 - KEYBOARD, keyboard: false }), true);
	assert.equal(stuck({ inner: 651, shown: 652 - KEYBOARD, keyboard: false }), false);
});

const safari = { kind: 'ios', browser: 'safari', family: 'phone', version: '27.2' } as unknown as Target;
const inApp = { ...safari, browser: 'sfsafariviewcontroller', version: '15.5' } as unknown as Target;
const site = { url: (_build: 'prod' | 'demo', route: string) => `http://127.0.0.1:1/${route}` };

/** A device whose page shows `shown` in turn, and what it was asked to reopen. */
function phone(shown: number[], keyboard = false, reopen?: () => Promise<void>) {
	const reopened: string[] = [];
	const device = {
		info: { platform: 'ios' },
		keyboard: { shown: async () => keyboard },
		call: async (name: string) => (name === 'windowShown' ? { width: 402, inner: 651, shown: shown.shift(), top: null } : { innerWidth: 402, innerHeight: 651, visual: { offsetLeft: 0, offsetTop: 0, width: 402, height: 651, scale: 1 }, scrollX: 0, scrollY: 0 }),
		reopen: async (url: string) => {
			reopened.push(url);
			await reopen?.();
		}
	} as unknown as Device;
	return { device, reopened };
}

test('Safari stuck at the keyboard\u2019s height is started afresh on the blank page, and the report says so', async () => {
	const { device, reopened } = phone([216, 651]);
	const line = await afreshIfStuck(safari, device, site, () => {});
	assert.deepEqual(reopened, ['http://127.0.0.1:1/__ci/blank']);
	assert.match(line ?? '', /^Safari was started afresh after "Back while turned": .*\(216 of 651 px shown\).*on its blank page then 651 of 651 px shown$/);
	// Its in-app view the same, by its own name.
	const view = phone([299, 670]);
	assert.match((await afreshIfStuck(inApp, view.device, site, () => {})) ?? '', /^Safari\u2019s in-app view was started afresh after "Back while turned"/);
	assert.deepEqual(view.reopened, ['http://127.0.0.1:1/__ci/blank']);
	// Still short after it: said so.
	assert.match((await afreshIfStuck(safari, phone([216, 216]).device, site, () => {})) ?? '', /216 of 651 px shown, still short$/);
});

test('nothing is started afresh with the window whole, a keyboard up, or elsewhere than Safari on iOS and its in-app view', async () => {
	for (const [target, p] of [
		[safari, phone([651])],
		[safari, phone([216], true)],
		[{ ...safari, browser: 'firefox' } as Target, phone([216])],
		[{ ...safari, browser: 'wkwebview' } as Target, phone([216])],
		[{ kind: 'android', browser: 'chrome' } as unknown as Target, phone([216])]
	] as const) {
		assert.equal(await afreshIfStuck(target, p.device, site, () => {}), undefined);
		assert.deepEqual(p.reopened, []);
	}
});

/** A device whose page shows `shown` in turn, the last for good, with a keyboard as `keyboard` says for each. */
function turnedBack(shown: number[], keyboard: (boolean | undefined)[] = [], inputs: string[] | Error = ['812 resize  (651 high, scrolled 0)']) {
	let n = -1;
	const at = <T,>(list: T[]) => list[Math.min(n, list.length - 1)];
	return {
		keyboard: { shown: async () => at(keyboard) ?? false },
		call: async (name: string) => {
			if (name !== 'trace') return page(name);
			if (inputs instanceof Error) throw inputs;
			return { trace: [], inputs };
		}
	} as unknown as Device;
	function page(name: string) {
		return name === 'windowShown' ? (n++, { width: 402, inner: 651, shown: at(shown), top: null }) : { innerWidth: 402, innerHeight: 651, visual: { offsetLeft: 0, offsetTop: 0, width: 402, height: 651, scale: 1 } };
	}
}
// `settled` holds each look for 0.9 s.
const QUICK = { within: 2500, stays: 1500, every: 1 };

test('turned back, a height the app puts right passes and is said, also where Safari shortens it only a moment later', async () => {
	const notes: string[] = [];
	await heightComesBack(safari, turnedBack([651, 216, 387, 651], [false, false, true, false]), (line) => notes.push(line), { ...QUICK, within: 10_000 });
	assert.equal(notes.length, 1);
	assert.match(notes[0]!, /^Safari kept the keyboard's height with no keyboard up \(216 of 651 px shown\); \d+\.\d s later the app had put it right \(651 of 651 px shown\)$/);
	// Counted from the look at which it was whole for good (the fourth, each 0.9 s), not from the first.
	assert.ok(Number(/([\d.]+) s later/.exec(notes[0]!)![1]) > 3, notes[0]);
	await heightComesBack(safari, turnedBack([651]), (line) => notes.push(line), QUICK);
	assert.equal(notes[1], 'The height was whole when first looked at (651 of 651 px shown), and the app had raised no keyboard: its cure was not needed');
});

test('turned back, a height the app had put right before the first look is not said to have needed no cure', async () => {
	const said = async (inputs: string[] | Error) => {
		const notes: string[] = [];
		await heightComesBack(inApp, turnedBack([651], [], inputs), (line) => notes.push(line), QUICK);
		return notes.join('\n');
	};
	assert.match(await said(['812 resize  (670 high, scrolled 0)', '2105 focusin INPUT  (670 high, scrolled 0)']), /: Safari\u2019s in-app view had kept the keyboard's height, and the app had put it right by a keyboard of its own$/);
	// A field of the page's own, named or with words, is not the app's.
	assert.match(await said(['90 focusin INPUT[q=] Cerca (670 high, scrolled 0)', '95 focusin INPUT Cerca (670 high, scrolled 0)']), /not needed$/);
	for (const nothing of [[], Error('no answer')]) assert.match(await said(nothing), /before that was not seen$/);
});

test('turned back, a height that stays the keyboard\u2019s fails; with a keyboard up it is only said', async () => {
	await assert.rejects(heightComesBack(safari, turnedBack([216]), () => assert.fail('a note'), QUICK), /^Error: The page stays at the keyboard's height with no keyboard up: 216 of 651 px shown, over \d+ s after the phone was turned back. A fault of Safari, /);
	await assert.rejects(heightComesBack(inApp, turnedBack([299]), () => assert.fail('a note'), QUICK), /299 of 651 px shown, .* A fault of Safari\u2019s in-app view, /);
	const notes: string[] = [];
	await heightComesBack(safari, turnedBack([216], [true]), (line) => notes.push(line), QUICK);
	assert.match(notes[0]!, /a keyboard up: whether the app puts the height right was not seen$/);
	for (const target of [{ ...safari, browser: 'firefox' }, { ...safari, browser: 'wkwebview' }, { kind: 'android', browser: 'chrome' }] as unknown as Target[])
		await heightComesBack(target, turnedBack([216]), () => assert.fail('a note'), QUICK);
});

test('all of the window told with a keyboard up is a keyboard the page did not hear of', () => {
	// The iPhone of iOS 27.2 turned back with a PIN half typed (30 Dec 2026): 640 of 640 shown, or 386.
	assert.equal(unheard({ inner: 640, shown: 640, keyboard: true }), true);
	assert.equal(unheard({ inner: 640, shown: 386, keyboard: true }), false);
	assert.equal(unheard({ inner: 640, shown: 640, keyboard: false }), false);
	assert.equal(unheard({ inner: 640, shown: 640, keyboard: undefined }), false);
	// The lowest keyboard measured, iOS 15.5's for digits.
	assert.equal(unheard({ inner: 540, shown: 350, keyboard: true }), false);
	// A window that shrinks with the page scrolled, as an iPad's did: told of.
	assert.equal(unheard({ inner: 386, shown: 386, from: 189, keyboard: true }), false);
	assert.equal(unheard({ inner: 640, shown: 640, from: 0, keyboard: true }), true);
	// The browser's bars alone are not a keyboard.
	assert.equal(unheard({ inner: 651, shown: 651 - BARS, keyboard: true }), true);
	assert.equal(unheard({ inner: 651, shown: 650 - BARS, keyboard: true }), false);
});

test('turned back, a keyboard the page is told of passes; one it is never told of fails', async () => {
	const notes: string[] = [];
	const say = (line: string) => void notes.push(line);
	await keysAreHeard(safari, turnedBack([386], [true]), say, QUICK);
	assert.match(notes.at(-1)!, /^Safari had told of its keyboard when first looked at \(386 of 651 px shown\): /);
	// The turned phone's height first, then all of it, then the keyboard's: the first proves nothing.
	await keysAreHeard(safari, turnedBack([278, 651, 386], [true]), say, { ...QUICK, within: 10_000 });
	assert.match(notes.at(-1)!, /^Safari did not tell of its keyboard \(651 of 651 px shown\); \d+\.\d s later the app had put it right \(386 of 651 px shown\)$/);
	assert.equal(notes.length, 2);
	await assert.rejects(keysAreHeard(safari, turnedBack([278, 651], [true]), () => assert.fail('a note'), QUICK), /^Error: The page is not told of the keyboard over it: 651 of 651 px shown with the keyboard up, over \d+ s .* A fault of Safari, /);
	await assert.rejects(keysAreHeard(inApp, turnedBack([651], [true]), () => assert.fail('a note'), QUICK), /A fault of Safari\u2019s in-app view, /);
});

test('turned back, neither one slow look nor a keyboard that comes late is a keyboard not told of', async () => {
	const notes: string[] = [];
	const say = (line: string) => void notes.push(line);
	// The first look takes longer than all of the time, and Safari tells of the keyboard meanwhile.
	const slow = turnedBack([651, 386], [true]);
	const call = slow.call.bind(slow) as (name: string) => Promise<unknown>;
	let first = true;
	slow.call = (async (name: string) => {
		const seen = await call(name);
		if (name === 'windowShown' && first) await delay(QUICK.within);
		if (name === 'windowShown') first = false;
		return seen;
	}) as Device['call'];
	await keysAreHeard(safari, slow, say, QUICK);
	// The keyboard comes at the end of that time, and Safari tells of it a look later.
	await keysAreHeard(safari, turnedBack([651, 651, 651, 386], [false, false, true]), say, QUICK);
	assert.equal(notes.length, 2);
	for (const note of notes) assert.match(note, /^Safari did not tell of its keyboard \(651 of 651 px shown\); /);
	// Coming as late and never told of, it fails.
	await assert.rejects(keysAreHeard(safari, turnedBack([651], [false, false, true]), () => assert.fail('a note'), QUICK), /not told of the keyboard/);
});

test('turned back, no keyboard up or a device that cannot say is only said, and other browsers are not looked at', async () => {
	const notes: string[] = [];
	const say = (line: string) => void notes.push(line);
	await keysAreHeard(safari, turnedBack([651], [false]), say, QUICK);
	assert.match(notes.at(-1)!, /, no keyboard up: whether the page is told of the keyboard was not seen$/);
	const mute = { ...turnedBack([651]), keyboard: undefined } as unknown as Device;
	await keysAreHeard(safari, mute, say, QUICK);
	assert.match(notes.at(-1)!, /, the device not saying whether a keyboard is up: /);
	for (const target of [{ ...safari, browser: 'firefox' }, { ...safari, browser: 'wkwebview' }, { kind: 'android', browser: 'chrome' }] as unknown as Target[])
		await keysAreHeard(target, turnedBack([651], [true]), () => assert.fail('a note'), QUICK);
	assert.equal(notes.length, 2);
});

test('a start that fails is said, and does not fail the scenario', async () => {
	const { device } = phone([216], false, async () => {
		throw Error('Safari did not start');
	});
	assert.match((await afreshIfStuck(safari, device, site, () => {})) ?? '', /could not be looked at, or Safari not started afresh: Safari did not start$/);
});
