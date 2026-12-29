import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KNOWN, type Known, covers, knownFor, knownLine } from './known.ts';
import { targets } from './matrix.ts';
import { JOINED, SMALL, select } from './selection.ts';

const entry = (more: Partial<Known> = {}): Known => ({
	target: 'ios-27.2-phone-2',
	scenario: 'reduced motion: flows 1 of 2',
	says: 'Timed out after 20 s waiting for the software keyboard',
	flows: ['coffeecapp-password'],
	reason: 'the keyboard never comes in the simulator',
	run: '52456123524',
	added: '2026-12-29',
	until: '2027-01-12',
	...more
});

test('each known red names a target of the small set and one scenario, why, and holds two weeks at most', () => {
	const small = new Set([...Object.keys(SMALL), ...JOINED.map((j) => j.id)]);
	for (const k of KNOWN) {
		assert.ok(small.has(k.target), `${k.target}: no target of the small set`);
		assert.ok(k.scenario.trim() && !/[*^$]/.test(k.scenario), `${k.target}: one scenario by its name`);
		assert.doesNotThrow(() => new RegExp(k.says), k.target);
		assert.ok(k.says.length >= 10, `${k.target} ${k.scenario}: says too little to tell its failure from another`);
		assert.ok(k.reason.length > 20 && /^\d{11}$/.test(k.run), `${k.target} ${k.scenario}: why, and the run`);
		if (k.flows) assert.match(k.scenario, /^reduced motion: flows \d+ of \d+$/, 'flows only there');
		assert.match(k.added, /^\d{4}-\d{2}-\d{2}$/);
		assert.match(k.until, /^\d{4}-\d{2}-\d{2}$/);
		const days = (Date.parse(k.until) - Date.parse(k.added)) / 86_400_000;
		assert.ok(days >= 0 && days <= 14, `${k.target} ${k.scenario}: ${days} days`);
	}
	assert.equal(new Set(KNOWN.map((k) => `${k.target} ${k.scenario}`)).size, KNOWN.length, 'one entry a scenario');
});

test('an entry covers its failure only: in its flows, saying what it says', () => {
	const k = entry();
	const own = 'coffeecapp-password: Step "fill dialog[open] input": Timed out after 20 s waiting for the software keyboard; what showed instead is in …';
	assert.ok(covers(k, Error(own)));
	// Another flow failing beside it, or alone, counts.
	assert.ok(!covers(k, Error(`${own} || sign-in: Step "press main button": no marker`)));
	assert.ok(!covers(k, Error('sign-in: Step "press main button": no marker')));
	// The same flow failing otherwise counts.
	assert.ok(!covers(k, Error('coffeecapp-password: Step "see .toaster": Timed out after 20 s waiting for .toaster')));
	// Without flows: the scenario's whole failure says it.
	const layer = entry({ scenario: 'layer appointment-qr', flows: undefined, says: '^\\[data-ci-closer\\]: no marker on the' });
	assert.ok(covers(layer, Error('[data-ci-closer]: no marker on the 720×1280 screen: something hides the control')));
	assert.ok(!covers(layer, Error('appointment-qr open: A dialog off what the screen shows')));
});

test('an entry is for its target in any of its parts, through its last day', () => {
	const list = [entry()];
	assert.deepEqual(knownFor({ id: 'ios-27.2-phone-2-part1', small: '2027-01-12' }, 'reduced motion: flows 1 of 2', list), list);
	assert.deepEqual(knownFor({ id: 'ios-27.2-phone-2', small: '2027-01-13' }, 'reduced motion: flows 1 of 2', list), []);
	assert.deepEqual(knownFor({ id: 'ios-27.2-phone-2', small: '2027-01-01' }, 'flow sign-in', list), []);
	assert.deepEqual(knownFor({ id: 'ios-27.2-phone-3', small: '2027-01-01' }, 'reduced motion: flows 1 of 2', list), []);
	assert.match(knownLine(entry()), /^Known red until 2027-01-12: the keyboard never comes in the simulator \(run 52456123524; config\/known\.ts\)$/);
});

test('a full set, or a wave of it, knows no red: its failures count, and are the owner’s to accept', () => {
	const holding = (selection: 'small' | 'all' | 'first' | 'second') =>
		select([...targets], selection, '2026-12-30').targets.flatMap((t) => KNOWN.flatMap((k) => knownFor(t, k.scenario)));
	for (const selection of ['all', 'first', 'second'] as const) assert.deepEqual(holding(selection), [], selection);
	assert.ok(KNOWN.every((k) => holding('small').includes(k)), 'each holds in the small set');
});
