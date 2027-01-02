import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KNOWN, type Known, countsKnown, covers, hasKnown, knownFor, knownHolds, knownLine } from './known.ts';
import { targets } from './matrix.ts';
import { wholes } from './parts.ts';

const entry = (more: Partial<Known> = {}): Known => ({
	target: 'ios-27.2-phone-2',
	scenario: 'reduced motion: flows 1 of 3',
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

test("what Firefox's bar covers is known only with the bar over the page, and only what stands in the page's top row", () => {
	const known = (scenario: string, target = 'android-33-phone-firefox-1') => KNOWN.find((k) => k.target === target && k.scenario === scenario)!;
	const [first, second, layers] = ['reduced motion: flows 1 of 3', 'reduced motion: flows 2 of 3', 'reduced motion: layers 2 of 2'].map((scenario) => known(scenario));
	const sign = "; Firefox's address bar lay 112 px over the page, and a finger's scroll left it so";
	const hidden = 'no marker on the 720×1280 screen: something hides the control (the keyboard, a bar, another window) (4,4 in a page scrolled 0, then 4,4 in a page scrolled 0) [keyboard down; layer none (depth 0)]';
	const back = (flow: string, bar = sign, control = 'main.remote-tab button "Torna all’app"') => `${flow}: Step "press ${control}": ${control}: ${hidden}${bar}`;
	assert.ok(covers(first!, Error(back('sign-in-given-up'))));
	assert.ok(covers(second!, Error(back('sign-in-same-tab-abandoned'))));
	assert.ok(covers(known('reduced motion: flows 1 of 3', 'android-32-phone-firefox-1'), Error(back('sign-in-given-up'))));
	// Hidden by anything else, another control, another flow, or the page throwing beside it, counts.
	assert.ok(!covers(first!, Error(back('sign-in-given-up', ''))));
	assert.ok(!covers(first!, Error(back('sign-in-given-up', sign, 'main button "Continua"'))));
	assert.ok(!covers(first!, Error(back('sign-in-given-up') + ' || ' + back('onboarding'))));
	assert.ok(!covers(first!, Error(`${back('sign-in-given-up')} | Exceptions: TypeError: x is undefined`)));
	const closer = (name: string, bar = "; Firefox's address bar lay 112 px over the page, a dialog being open") =>
		`${name}: [data-ci-closer]: partly covered: 2 of the 3 marker colours seen, not a whole set in one column (264,42 in a page scrolled 93, then 264,42 in a page scrolled 93) [keyboard down; layer dialog (depth 1)]${bar}`;
	assert.ok(covers(layers!, Error(closer('onboarding-coffeecapp'))));
	assert.ok(!covers(layers!, Error(closer('onboarding-coffeecapp', ''))));
	assert.ok(!covers(layers!, Error(closer('calendars'))));
	assert.ok(!covers(layers!, Error(`${closer('onboarding-coffeecapp', '')} || ${closer('onboarding-coffeecapp')}`)));
	const event = known('reduced motion: layers 1 of 2', 'android-32-phone-firefox-1');
	assert.ok(covers(event, Error(closer('event'))));
	assert.ok(covers(known('reduced motion: layers 2 of 2', 'android-32-phone-firefox-1'), Error(closer('onboarding-coffeecapp'))));
	assert.equal(known('reduced motion: layers 1 of 2'), undefined, 'the lesson passes on Android 13');
	for (const more of [closer('onboarding-coffeecapp'), closer('calendars'), closer('event', ''), 'appointment-qr: [data-ci-closer]: no marker on the 720×1280 screen']) {
		assert.ok(!covers(event, Error(`${closer('event')} || ${more}`)), more);
		assert.ok(!covers(event, Error(`${more} || ${closer('event')}`)), more);
	}
	// The bar lies over the page's top: the same button further down, or with the keyboard up, is hidden by something else.
	for (const [entry, text, place] of [[first!, back('sign-in-given-up'), '(4,4 '], [event, closer('event'), '(264,42 ']] as const) {
		assert.ok(!covers(entry, Error(text.replaceAll(place, '(4,400 '))), 'further down');
		assert.ok(!covers(entry, Error(text.replaceAll(place, '(264,-9 '))), 'above the page');
		assert.ok(!covers(entry, Error(text.replace('keyboard down', 'keyboard up'))), 'the keyboard up');
	}
	assert.ok(!covers(first!, Error(back('sign-in-given-up').replace('; Firefox', ' | Exceptions: TypeError; Firefox'))));
});

test('an entry is for its target in any of its parts, through its last day', () => {
	const list = [entry()];
	const flows = 'reduced motion: flows 1 of 3';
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
