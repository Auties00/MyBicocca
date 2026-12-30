import '../jumpingClock.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { alike, closedByEscape, escapeReaches, focusBack, heard, OFFER_WAIT, passedOver, passesLinks, secondEscape, walkDialog, type Focus, type Walker } from './focusWalk.ts';

// A dialog as the walk sees it: its stops by name, and what each press does from each place. A place is a
// stop's index, or a name for what else holds the focus (a scroller, a date's part, the page behind).
type Place = number | string;
let NAMES = ['input "PIN"', 'button "Annulla"', 'button "Avanti"'];

function dialog(moves: { tab: (at: Place) => Place; shiftTab: (at: Place) => Place }, opts: { ringless?: number[]; start?: Place; noRingWithin?: boolean; links?: number[] } = {}) {
	let at: Place = opts.start ?? 0;
	// Where the last press left the focus: a press that stays on it moved within the stop.
	let before: Place | undefined;
	const pressed: string[] = [];
	const focus = (): Focus =>
		({
			inside: typeof at === 'number' || at.startsWith('in:') || at.startsWith('rest:'),
			resting: typeof at === 'string' && at.startsWith('rest:'),
			stop: typeof at === 'number' ? at : null,
			names: NAMES,
			links: opts.links ?? [],
			active: at === 'browser' ? null : typeof at === 'number' ? NAMES[at] : at.replace(/^(in|rest):/, ''),
			pageFocused: at !== 'browser',
			ring: { visible: !(typeof at === 'number' && (opts.ringless?.includes(at) || (opts.noRingWithin && at === before))), how: '' }
		}) as unknown as Focus;
	const walker: Walker = {
		key: async (key) => {
			pressed.push(key);
			before = at;
			at = key === 'Tab' ? moves.tab(at) : moves.shiftTab(at);
		},
		focus: async () => focus()
	};
	return { walker, start: focus(), pressed };
}

test('a page that has its Tab late is asked for the focus once it had it, and no stop is passed over', async () => {
	/* The page as it was on Android 12: each key reaches it only some readings after it was pressed. */
	const late = dialog(round);
	let seen = 0;
	let waiting: (() => Promise<void>) | undefined;
	let asked = 0;
	const count = async () => {
		if (waiting && ++asked > 3) {
			await waiting();
			waiting = undefined;
			seen++;
		}
		return seen;
	};
	const press = async (key: 'Tab' | 'Shift+Tab') => {
		asked = 0;
		waiting = () => late.walker.key(key);
	};
	const walker: Walker = { key: async (key) => void (await heard(() => press(key), count, { poll: 1 })), focus: late.walker.focus };
	assert.deepEqual(await walkDialog(walker, late.start), { problems: [], inside: true, passed: [] });
	assert.deepEqual(late.pressed, ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']);
});

test('an Escape a phone\u2019s keyboard took is pressed once more, one the page had never is, nor one of a desktop', async () => {
	/** `had`: how many of the presses the page has; `open`: whether the layer still is after them. */
	const pressed = async (keyboard: boolean, had: number, open = true) => {
		const notes: string[] = [];
		let presses = 0;
		await escapeReaches(
			keyboard,
			{ press: async () => void presses++, seen: async () => Math.max(0, presses - (1 - had)), open: async () => open, note: (text) => void notes.push(text) },
			{ wait: 20, poll: 5 }
		);
		return [presses, notes.length];
	};
	assert.deepEqual(await pressed(true, 0), [2, 1], 'the keyboard took the first');
	assert.deepEqual(await pressed(true, 1), [1, 0], 'the page had it: a dialog that stays open then is at fault');
	assert.deepEqual(await pressed(true, 0, false), [1, 0], 'the layer has gone all the same');
	assert.deepEqual(await pressed(false, 0), [1, 0], 'no such keyboard');
});

test('a key the page never has is waited for no longer than its time, and another document counts as having had it', async () => {
	assert.equal(await heard(async () => {}, async () => 4, { wait: 30, poll: 5 }), false);
	let seen = 4;
	assert.equal(await heard(async () => void (seen = 0), async () => seen, { wait: 30, poll: 5 }), true);
});

/** Round inside, as the ARIA dialog pattern has it. */
const round = {
	tab: (at: Place) => (typeof at === 'number' ? (at + 1) % 3 : 0),
	shiftTab: (at: Place) => (typeof at === 'number' ? (at + 2) % 3 : 2)
};

test('a dialog Tab goes round both ways passes, ending inside', async () => {
	const { walker, start, pressed } = dialog(round);
	assert.deepEqual(await walkDialog(walker, start), { problems: [], inside: true, passed: [] });
	assert.deepEqual(pressed, ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']);
});

test('it goes round from where the dialog opened: on a later stop, or on the dialog itself', async () => {
	const later = dialog(round, { start: 1 });
	assert.deepEqual((await walkDialog(later.walker, later.start)).problems, []);
	const itself = dialog(round, { start: 'in:dialog' });
	assert.deepEqual((await walkDialog(itself.walker, itself.start)).problems, []);
});

test('what takes the focus without being a stop (a scroller, a date field’s parts) is gone by', async () => {
	const { walker, start } = dialog({
		tab: (at) => (at === 1 ? 'in:scroller' : at === 'in:scroller' ? 2 : round.tab(at)),
		shiftTab: (at) => (at === 2 ? 'in:scroller' : at === 'in:scroller' ? 1 : round.shiftTab(at))
	});
	assert.deepEqual((await walkDialog(walker, start)).problems, []);
});

test("leaving for the browser's interface fails, and nothing more is pressed into it", async () => {
	const { walker, start, pressed } = dialog({ tab: (at) => (at === 2 ? 'browser' : round.tab(at)), shiftTab: round.shiftTab });
	const walked = await walkDialog(walker, start);
	assert.deepEqual(walked.problems, [`Tab left the dialog for the browser's interface, from button "Avanti", where it should go round inside`]);
	assert.equal(walked.inside, false);
	assert.deepEqual(pressed, ['Tab', 'Tab', 'Tab']);
});

test('Shift+Tab out of the first stop fails too, as does Tab into the page behind', async () => {
	const back = dialog({ tab: round.tab, shiftTab: (at) => (at === 0 ? 'browser' : round.shiftTab(at)) });
	assert.match((await walkDialog(back.walker, back.start)).problems[0]!, /^Shift\+Tab left the dialog for the browser's interface, from input "PIN"/);
	const behind = dialog({ tab: (at) => (at === 2 ? 'link "Behind"' : round.tab(at)), shiftTab: round.shiftTab });
	assert.match((await walkDialog(behind.walker, behind.start)).problems[0]!, /^Tab left the dialog for link "Behind", in the page behind it, from button "Avanti"/);
});

test('a stop Tab skips is named, each way', async () => {
	const { walker, start } = dialog({ tab: (at) => (at === 0 ? 2 : round.tab(at)), shiftTab: round.shiftTab });
	assert.deepEqual((await walkDialog(walker, start)).problems, ['Tab went round the dialog without reaching: button "Annulla"']);
});

test('a dialog Tab never gets round is named, with what it missed', async () => {
	const { walker, start } = dialog({ tab: (at) => (at === 0 ? 1 : at === 1 ? 0 : at), shiftTab: round.shiftTab });
	assert.match((await walkDialog(walker, start)).problems[0]!, /^Tab did not go round the dialog in 17 presses, from .*; never reached: button "Avanti"$/);
});

test("a press within a stop (a date field's parts) is not asked for a ring, Tab's arrival is", async () => {
	let part = 0;
	const parts = dialog(
		{
			tab: (at) => (at === 1 && part++ === 0 ? 1 : round.tab(at)),
			shiftTab: round.shiftTab
		},
		{ noRingWithin: true }
	);
	assert.deepEqual((await walkDialog(parts.walker, parts.start)).problems, []);
});

test('a stop without its ring is named once, after a second look', async () => {
	const { walker, start } = dialog(round, { ringless: [1] });
	assert.deepEqual((await walkDialog(walker, start)).problems, ['No focus ring on: button "Annulla"']);
});

// The broken cases of a trap that keeps Tab inside yet takes it the wrong way.
const FOUR = ['button "A"', 'button "B"', 'button "C"', 'button "D"'];
/** A dialog of four stops whose Tab goes `order`, and Shift+Tab `back` (both as lists of stops, round). */
function ordered(order: number[], back: number[], start: Place = 0) {
	NAMES = FOUR;
	const after = (list: number[], at: Place) => (typeof at === 'number' ? list[(list.indexOf(at) + 1) % list.length]! : list[0]!);
	return dialog({ tab: (at) => after(order, at), shiftTab: (at) => after(back, at) }, { start });
}

test('a wrong order fails, each way it is wrong, naming the stop it should have gone to', async (t) => {
	t.after(() => (NAMES = ['input "PIN"', 'button "Annulla"', 'button "Avanti"']));
	const both = ordered([0, 2, 1, 3], [3, 1, 2, 0]);
	assert.deepEqual((await walkDialog(both.walker, both.start)).problems, [
		'Tab went from button "A" to button "C", not to button "B"',
		'Shift+Tab went from button "D" to button "B", not to button "C"'
	]);
	const back = ordered([0, 1, 2, 3], [3, 1, 2, 0]);
	assert.deepEqual((await walkDialog(back.walker, back.start)).problems, ['Shift+Tab went from button "D" to button "B", not to button "C"']);
});

test('a first Tab that goes to the last stop fails', async (t) => {
	t.after(() => (NAMES = ['input "PIN"', 'button "Annulla"', 'button "Avanti"']));
	const first = ordered([3, 0, 1, 2], [3, 2, 1, 0], 'in:dialog');
	assert.match((await walkDialog(first.walker, first.start)).problems.join(' | '), /^Tab went from dialog to button "D", not to button "A"/);
});

test('Shift+Tab leaving from the second stop fails', async () => {
	const { walker, start } = dialog({ tab: round.tab, shiftTab: (at) => (at === 1 ? 'browser' : round.shiftTab(at)) }, { start: 2 });
	const walked = await walkDialog(walker, start);
	assert.match(walked.problems[0]!, /^Shift\+Tab left the dialog for the browser's interface, from button "Annulla"/);
});

test('the focus resting on something that is no stop (an end stop of a trap) fails', async () => {
	const { walker, start } = dialog({ tab: (at) => (at === 2 ? 'rest:span' : round.tab(at)), shiftTab: round.shiftTab });
	const walked = await walkDialog(walker, start);
	assert.deepEqual(walked.problems, ['Tab left the focus on span, no stop of the dialog, from button "Avanti"']);
	assert.equal(walked.inside, true);
});

test('a stop that comes and goes under way is named beside what fails, and is no failure alone', async () => {
	const text = 'div.body "La bozza"';
	const walk = async (during: number) => {
		const { walker, start } = dialog(round);
		let presses = 0;
		const with4 = (f: Focus): Focus => ({ ...f, names: [f.names[0]!, text, ...f.names.slice(1)], stops: 4, stop: f.stop ? f.stop + 1 : f.stop });
		return walkDialog({ key: (k) => (presses++, walker.key(k)), focus: async () => (presses === during ? with4(await walker.focus()) : walker.focus()) }, start);
	};
	const failed = (await walk(2)).problems;
	assert.equal(failed.length, 2);
	assert.match(failed[0]!, /^Tab went from button "Annulla" to stop 4, not to button "Avanti"$/);
	assert.equal(failed[1], `The dialog's stops changed during the walk: ${text} came`);
	assert.deepEqual((await walk(3)).problems, []);
});

// Vivaldi's Tab, which passes over links by its own default. Two of the dialog's four stops are links; `links` are the stops passed over.
const pass = (links: number[], start: Place) => {
	NAMES = ['button "Chiudi"', 'link "Dispensa"', 'button "Salva"', 'link "Aiuto"'];
	const stops = [0, 1, 2, 3].filter((at) => !links.includes(at));
	const step = (at: Place, by: 1 | -1) => {
		if (typeof at !== 'number') return stops.at(by === 1 ? 0 : -1)!;
		for (let to = (at + by + 4) % 4; ; to = (to + by + 4) % 4) if (stops.includes(to)) return to;
	};
	return dialog({ tab: (at) => step(at, 1), shiftTab: (at) => step(at, -1) }, { start, links: [1, 3] });
};

test('links passed over are named, not asked for, in the browser that passes over them', async (t) => {
	t.after(() => (NAMES = ['input "PIN"', 'button "Annulla"', 'button "Avanti"']));
	for (const start of [0, 1, 3, 'in:dialog'] as const) {
		const { walker, start: at } = pass([1, 3], start);
		assert.deepEqual(await walkDialog(walker, at, true), { problems: [], inside: true, passed: ['link "Dispensa"', 'link "Aiuto"'] }, `from ${start}`);
	}
	const other = pass([1, 3], 0);
	assert.deepEqual((await walkDialog(other.walker, other.start)).problems, ['Tab did not go round the dialog in 22 presses, from button "Chiudi"; never reached: link "Dispensa", link "Aiuto"']);
	assert.deepEqual(['vivaldi', 'chrome', 'safari'].filter(passesLinks), ['vivaldi']);
	assert.equal(passedOver([]), null);
	assert.match(passedOver(['link "Aiuto"', 'link "Aiuto"'])!, /own default .*: link "Aiuto"$/);
});

test('what is no link is asked for there too, and every link once one is reached', async (t) => {
	t.after(() => (NAMES = ['input "PIN"', 'button "Annulla"', 'button "Avanti"']));
	const button = pass([1, 2, 3], 0);
	assert.deepEqual((await walkDialog(button.walker, button.start, true)).problems, ['Tab did not go round the dialog in 22 presses, from button "Chiudi"; never reached: button "Salva"']);
	const one = pass([1], 0);
	assert.deepEqual((await walkDialog(one.walker, one.start, true)).problems, ['Tab went round the dialog without reaching: link "Dispensa"']);
	const all = pass([], 0);
	assert.deepEqual(await walkDialog(all.walker, all.start, true), { problems: [], inside: true, passed: [] });
});

test('a second Escape is allowed for the field of a saved password in Safari on a Mac alone', () => {
	const at = { layer: 'dialog' as const, inside: true, password: true };
	assert.match(secondEscape(true, at) ?? '', /saved password/);
	assert.equal(secondEscape(false, at), null, 'another browser, or Safari on an iPhone');
	assert.equal(secondEscape(true, { ...at, password: false }), null, 'another field, a PIN\u2019s among them');
	assert.equal(secondEscape(true, { ...at, inside: false }), null, 'a field behind the dialog');
	assert.equal(secondEscape(true, { ...at, layer: 'popover' }), null, 'no dialog');
});

test('a dialog that takes two Escapes fails without that reason, one that takes three fails with it', async () => {
	/** A layer that closes at the `takes`-th Escape, and what was done to it, in order. */
	const escapes = (takes: number) => {
		const did: string[] = [];
		const pressed = () => did.filter((one) => one === 'Escape').length;
		const steps = {
			press: async () => void did.push('Escape'),
			wait: async (ms: number) => void did.push(`${ms} ms`),
			closed: async (what: string) => {
				if (pressed() < takes) throw Error(`Timed out waiting for ${what}`);
			}
		};
		return { did, run: (why: string | null) => closedByEscape(steps, why) };
	};
	const plain = escapes(1);
	assert.equal(await plain.run(null), null);
	assert.deepEqual(plain.did, ['Escape'], 'pressed at once without a reason');
	const one = escapes(1);
	assert.equal(await one.run('a password field'), null);
	assert.deepEqual(one.did, [`${OFFER_WAIT} ms`, 'Escape'], 'no second press where the first closed it');
	const two = escapes(2);
	assert.equal(await two.run('a password field'), 'The first Escape did not close the dialog (a password field); the second did');
	assert.deepEqual(two.did, [`${OFFER_WAIT} ms`, 'Escape', 'Escape']);
	const without = escapes(2);
	await assert.rejects(without.run(null), /waiting for Escape to close it/);
	assert.deepEqual(without.did, ['Escape']);
	const three = escapes(3);
	await assert.rejects(three.run('a password field'), /Escape, pressed twice, to close it/);
	assert.deepEqual(three.did, [`${OFFER_WAIT} ms`, 'Escape', 'Escape']);
});

test('the focus after a closing is read once the page has drawn, so that a late frame is not taken for a lost focus', async () => {
	/** A page whose next frame comes after `frame` readings' time, and gives the focus back or not (CI run 52752408751). */
	const closed = (frame: number, returns: boolean) => {
		let time = 0;
		const read = (): Focus => ({ active: time >= frame && returns ? 'button "Vedi calendari"' : null }) as unknown as Focus;
		// Two readings that agree, as the scenarios settle it.
		const settled = async () => {
			for (let last: string | null | undefined; ; time++) {
				const { active } = read();
				if (active === last) return read();
				last = active;
			}
		};
		const drawn = async () => ((time = Math.max(time, Math.min(frame, 50))), frame <= 50);
		return { drawn, settled };
	};
	const notes: string[] = [];
	const late = closed(4, true);
	assert.equal((await closed(4, true).settled()).active, null, 'read at once, two readings agree on nothing');
	assert.equal((await focusBack(late.drawn, late.settled, (text) => notes.push(text))).active, 'button "Vedi calendari"');
	const lost = closed(4, false);
	assert.equal((await focusBack(lost.drawn, lost.settled, (text) => notes.push(text))).active, null, 'a focus that never comes back is still lost');
	assert.equal(notes.length, 0);
	const still = closed(99, true);
	assert.equal((await focusBack(still.drawn, still.settled, (text) => notes.push(text))).active, null);
	assert.deepEqual(notes, ['The page drew no frame after the layer closed']);
});

/** Readings one after another, each taking `each` ms on a clock of its own. */
function readings(values: string[], each: number) {
	let time = 0;
	let at = 0;
	const looked = () => at;
	const run = alike(
		async () => {
			time += each;
			return values[Math.min(at++, values.length - 1)]!;
		},
		(value) => value,
		'it to settle',
		{ poll: 0 },
		() => time
	);
	return { run, looked };
}

test('on a phone that takes longer over one reading than the whole wait, a second is still made', async () => {
	const { run, looked } = readings(['a', 'b', 'b'], 6000);
	assert.equal(await run, 'b');
	assert.equal(looked(), 3);
});

test('what never stands still fails, after the wait and four looks', async () => {
	const slow = readings(Array.from({ length: 99 }, (_, i) => String(i)), 6000);
	await assert.rejects(slow.run, /waiting for it to settle: 4 looks, no two in a row alike/);
	const quick = readings(Array.from({ length: 99 }, (_, i) => String(i)), 1000);
	await assert.rejects(quick.run, /6 looks/);
});

test("an Escape the browser takes for Back is said: the layer closes, and the page has no key", async () => {
	const escape = (keys: number, closes: boolean) => {
		let pressed = 0;
		return escapeReaches(
			true,
			{ press: async () => void pressed++, seen: async () => (pressed ? keys : 0), open: async () => !(pressed && closes), note: () => {} },
			{ wait: 0, poll: 0 }
		);
	};
	assert.equal(await escape(0, true), true);
	// The page's own closing, and an Escape that only empties the box.
	assert.equal(await escape(1, true), false);
	assert.equal(await escape(1, false), false);
});
