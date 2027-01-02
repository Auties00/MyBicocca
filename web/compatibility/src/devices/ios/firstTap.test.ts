import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NoClick } from '../clicked.ts';
import { barPositions, type Screen } from '../../config/schema.ts';
import { armsFirstTap, FirstTapArm, lostClick, lostFirstTap } from './firstTap.ts';

const lost = new NoClick('no click', 'BUTTON "Avanti"', 'BUTTON "Avanti"', true);
const when = { system: 'iOS 26.5', keyboardUp: false };

test("Safari 26's lost tap: down on the control and up on it, no keyboard, iOS 26 and later", () => {
	assert.equal(lostFirstTap(lost, when), true);
	assert.equal(lostFirstTap(lost, { ...when, system: 'iOS 27.0' }), true, 'and later versions');
	assert.equal(lostFirstTap(lost, { ...when, system: 'iOS 17.5' }), false);
	assert.equal(lostFirstTap(lost, { ...when, keyboardUp: true }), false);
	// Nor a press that ended otherwise: cancelled, busy, the finger up elsewhere, nowhere.
	assert.equal(lostFirstTap(Error('the browser cancelled the press'), when), false);
	assert.equal(lostFirstTap(new NoClick('no click', 'BUTTON "Avanti"', 'DIV "Pagina"', true), when), false);
	assert.equal(lostFirstTap(new NoClick('no click', null, null), when), false);
});

test("Safari's lost click after the mouse's events: made again only on that sign, the page read again unchanged", () => {
	const early = new NoClick('no click', 'BUTTON "Accedi"', 'BUTTON "Accedi"', true, true);
	const again = { doc: 'd1', click: null, cancelled: false, mouseBeforeUp: true, changedSinceMouseUp: false };
	assert.equal(lostClick(early, 'd1', again), true);
	// Not without the sign: the mouse's events after the lift (2215 presses, each with its click), or none.
	assert.equal(lostClick(new NoClick('no click', 'BUTTON "Accedi"', 'BUTTON "Accedi"', true), 'd1', again), false);
	assert.equal(lostClick(Error('no click'), 'd1', again), false);
	// Not where the finger was not on the control, or up elsewhere, or where the page could not say.
	assert.equal(lostClick(new NoClick('no click', 'DIV.backdrop', 'DIV.backdrop', false, true), 'd1', again), false);
	assert.equal(lostClick(new NoClick('no click', 'BUTTON "Accedi"', 'DIV "Pagina"', true, true), 'd1', again), false);
	assert.equal(lostClick(new NoClick('no click', 'BUTTON "Accedi"', 'BUTTON "Accedi"', null, true), 'd1', again), false);
	// Not unless read again now, the same document: a record that cannot be read gives no second press.
	assert.equal(lostClick(early, 'd1', null), false);
	assert.equal(lostClick(early, null, again), false);
	assert.equal(lostClick(early, 'd1', { ...again, doc: 'd2' }), false, 'the press left the page');
	// Not where a click came after all, the press was cancelled, or anything of the page changed since.
	assert.equal(lostClick(early, 'd1', { ...again, click: 'BUTTON "Accedi"' }), false);
	assert.equal(lostClick(early, 'd1', { ...again, cancelled: true }), false);
	assert.equal(lostClick(early, 'd1', { ...again, changedSinceMouseUp: true }), false);
	assert.equal(lostClick(early, 'd1', { ...again, changedSinceMouseUp: undefined }), false);
});

test('a tap that came down on something over the control is never made again', () => {
	// Down and up on the same layer, a backdrop over the control: the page kept the click.
	assert.equal(lostFirstTap(new NoClick('no click', 'DIV.backdrop', 'DIV.backdrop', false), when), false);
	// Where the page could not say (no control marked, or gone): not either.
	assert.equal(lostFirstTap(new NoClick('no click', 'BUTTON "Avanti"', 'BUTTON "Avanti"', null), when), false);
});

const phone = { browser: 'safari', family: 'phone', device: 'iPhone 17' } as const;
const move = { target: phone, system: 'iOS 26.5', where: 'compact', was: 'bottom', before: false } as const;

test('only the first move to compact on an iPhone with iOS 26 arms the next tap', () => {
	assert.equal(armsFirstTap(move), true);
	assert.equal(armsFirstTap({ ...move, was: undefined }), true, 'from the layout the browser kept');
	// Top, bottom, a second move to compact, compact already, an iPad, Firefox, iOS 18: none.
	assert.equal(armsFirstTap({ ...move, where: 'top' }), false);
	assert.equal(armsFirstTap({ ...move, where: 'bottom', was: 'top' }), false);
	assert.equal(armsFirstTap({ ...move, before: true }), false);
	assert.equal(armsFirstTap({ ...move, was: 'compact' }), false);
	assert.equal(armsFirstTap({ ...move, target: { ...phone, family: 'tablet', device: 'iPad Air 11-inch (M3)' } }), false);
	assert.equal(armsFirstTap({ ...move, target: { ...phone, browser: 'firefox' } }), false);
	assert.equal(armsFirstTap({ ...move, system: 'iOS 18.6' }), false);
});

test("the bars area's walk arms one press, at compact, only on a phone that does not start compact", () => {
	// As suite/areas/bars.ts runs it: each position placed, a press in it, the start put back after.
	const target = { kind: 'ios', version: '26.5', family: 'phone', device: 'iPhone 17', browser: 'safari' } as const;
	const walk = (start: 'top' | 'bottom' | 'compact', fails?: 'compact') => {
		const arm = new FirstTapArm(target, 'iOS 26.5', start);
		const armed: string[] = [];
		let at: 'top' | 'bottom' | 'compact' = start;
		const move = (where: typeof at) => {
			arm.placed(at, where);
			at = where;
		};
		for (const where of barPositions(target as unknown as Parameters<typeof barPositions>[0], { bars: start } as Screen)) {
			move(where);
			// A scenario that fails before its press presses nothing.
			if (where !== fails && arm.take()) armed.push(where);
			if (where !== start) move(start);
			// The next area's first press.
			if (arm.take()) armed.push(`after ${where}`);
		}
		return armed;
	};
	assert.deepEqual(walk('bottom'), ['compact'], 'phone-1');
	assert.deepEqual(walk('top'), ['compact'], 'phone-3');
	assert.deepEqual(walk('compact'), [], 'phone-2: compact put back is no first move to compact');
	// Moved to compact, back to the bottom before any press: the arm no press used is taken back.
	assert.deepEqual(walk('bottom', 'compact'), []);
});
