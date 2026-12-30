import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KNOWN, type Known, countsKnown, covers, hasKnown, knownFor, knownHolds, knownLine } from './known.ts';
import { targets } from './matrix.ts';
import { wholes } from './parts.ts';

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

test('each known red names a target of the matrix and one scenario, why, and holds two weeks at most', () => {
	const known = new Set(wholes(targets));
	for (const k of KNOWN) {
		assert.ok(known.has(k.target), `${k.target}: no target of the matrix`);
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

test("the sign-in's click on the Password row is known only with Firefox's bar over the page, in its flows", () => {
	const [first, second] = ['reduced motion: flows 1 of 2', 'reduced motion: flows 2 of 2'].map(
		(scenario) => KNOWN.find((k) => k.target === 'android-32-phone-firefox-1' && k.scenario === scenario)!
	);
	// The words of device run 52738710207, with the sign the device now adds.
	const step = 'Step "fill dialog[open] input[name=username] m.rossi99@campus.unimib.it": dialog[open] input[name=username]: ';
	const click = (on = 'div.top "Password"') =>
		`its click reached ${on}, not the control (finger down on input "Email di Ateneo", up on input "Email di Ateneo"), the page not having scrolled for 27550 ms`;
	const bar = "; Firefox's address bar lay 112 px over the page, a dialog being open";
	const missed = (flow: string, on?: string, sign = bar) => `${flow}: ${step}${click(on)}${sign}`;
	assert.ok(covers(first!, Error(missed('sign-in-given-up'))));
	assert.ok(covers(second!, Error([missed('sign-in-same-tab-abandoned'), missed('sign-in-same-tab-forward')].join(' || '))));
	// The same miss without the bar over the page is no known red: a student's tap there misses for another reason.
	assert.ok(!covers(first!, Error(missed('sign-in-given-up', undefined, ''))));
	assert.ok(!covers(second!, Error([missed('sign-in-same-tab-abandoned'), missed('sign-in-same-tab-pages', undefined, '')].join(' || '))));
	// The bar over the page with the click anywhere else, or with a layer that could not be read.
	assert.ok(!covers(first!, Error(missed('sign-in-given-up', 'div.top "Email di Ateneo"'))));
	assert.ok(!covers(first!, Error(missed('sign-in-given-up', undefined, "; Firefox's address bar lay 112 px over the page, a layer that could not be read being open"))));
	// Anything said after the sign, as the page's own exception, counts.
	assert.ok(!covers(first!, Error(`${missed('sign-in-given-up')} | Exceptions: TypeError: x is undefined`)));
	// Another flow, or the old window's marks, counts.
	assert.ok(!covers(first!, Error(missed('coffeecapp-password'))));
	assert.ok(!covers(first!, Error(`sign-in-given-up: ${step}partly covered: 1 of the 3 marker colours seen`)));
});

test('an entry is for its target in any of its parts, through its last day', () => {
	const list = [entry()];
	const flows = 'reduced motion: flows 1 of 2';
	assert.deepEqual(knownFor({ id: 'ios-27.2-phone-2-part1' }, flows, list, '2027-01-12'), list);
	assert.deepEqual(knownFor({ id: 'ios-27.2-phone-2' }, flows, list, '2027-01-13'), []);
	assert.deepEqual(knownFor({ id: 'ios-27.2-phone-2' }, 'flow sign-in', list, '2027-01-01'), []);
	assert.deepEqual(knownFor({ id: 'ios-27.2-phone-3' }, flows, list, '2027-01-01'), []);
	assert.ok(hasKnown({ id: 'ios-27.2-phone-2-part3' }, list) && !hasKnown({ id: 'ios-27.2-phone-3' }, list), 'past its date too: main tests the target itself');
	assert.deepEqual(['2027-01-12', '2027-01-13'].map((day) => knownHolds({ id: 'ios-27.2-phone-2-part3' }, day, list)), [true, false], 'a pass in spite of it stands until its end date');
	assert.match(knownLine(entry()), /^Known red until 2027-01-12: the keyboard never comes in the simulator \(run 52456123524; config\/known\.ts\)$/);
});

test('known reds count only where the run says so: a pull request’s', () => {
	assert.equal(countsKnown({ MYBICOCCA_KNOWN: '1' }), true);
	for (const env of [{}, { MYBICOCCA_KNOWN: '0' }, { MYBICOCCA_KNOWN: '' }, { MYBICOCCA_KNOWN: 'true' }]) assert.equal(countsKnown(env), false, JSON.stringify(env));
});
