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

test('Safari left at the keyboard\u2019s height: known only where every part says the visible part stayed so', () => {
	const of = (scenario: string) => KNOWN.find((k) => k.target === 'ios-27.2-phone-2' && k.scenario === scenario)!;
	// The words of CI run 52489105110, with what the screen showed (suite/steps.ts audit).
	const zoom = of('page zoom 200%');
	const covered = 'services at zoom 200%: Covered: a.tab "Calendario" by nothing (at -29 of 108, scrolled 3786 of 3691) | Fixed to the page, not to the window: nav.tabbar "Navigazione principale"';
	const security = 'settings/security at zoom 200%: Covered: button.btn.ghost.sm.icon-only "Copia il codice di supporto" by a.tab "Servizi" (at 60 of 108, scrolled 1910 of 2098, its top at 34) | The end of the page stays under the tab bar: p.hint "Indica questo codice"';
	const press = 'Step "press main button "Vedi calendari"": main button "Vedi calendari": the page says a press where it is marked meets nothing: the point is off the screen (point 108,146; the control 184 to 236; the window 201x326; the visible part 201x108 at 0,0 (page top 0); scrolled 0), not the control';
	const stuck = ' [the visible part 201x108 of the window 201x326]';
	assert.ok(covers(zoom, Error(`${covered}${stuck} || ${security}${stuck} || ${press}`)));
	assert.ok(covers(zoom, Error(`${covered}${stuck}`)));
	// The same failure with the visible part whole, in any one part, counts; so does one that does not say it.
	assert.ok(!covers(zoom, Error(`${covered} [the visible part 201x326 of the window 201x326]`)));
	assert.ok(!covers(zoom, Error(`${covered}${stuck} || ${security} [the visible part 201x326 of the window 201x326]`)));
	assert.ok(!covers(zoom, Error(covered)));
	// A keyboard that really is up: a field left in use, not Safari's fault.
	assert.ok(!covers(zoom, Error(`${covered} [the visible part 201x108 of the window 201x326, the keyboard up]`)));
	assert.ok(!covers(zoom, Error(press.replace('the visible part 201x108', 'the visible part 201x326'))));
	// Another failure beside it counts.
	assert.ok(!covers(zoom, Error(`${covered}${stuck} || Zoom 200% did not reach the page: it is 402px wide`)));
	assert.ok(!covers(zoom, Error(`services at zoom 200%: A word split over lines: h1 "Servizi"${stuck}`)));
	const spacing = of('text spacing (WCAG 1.4.12)');
	const fees = 'services/fees with text spacing at its screen: Cannot be scrolled into view: a.tab "Calendario" (at 6,575 98x64; shown 0,0 402x216; scrolled to 0) | The end of the page stays under the tab bar: span.amount "612,00 €"';
	const coffee = 'services/coffeecapp with text spacing at its screen: The end of the page stays under the tab bar: p.create "Non hai un account?" | Fixed to the page, not to the window: div.progress ""';
	const kept = ' [the visible part 402x216 of the window 402x651]';
	assert.ok(covers(spacing, Error(`${fees}${kept} || ${coffee}${kept}`)));
	assert.ok(!covers(spacing, Error(`${fees}${kept} || ${coffee} [the visible part 402x651 of the window 402x651]`)));
	assert.ok(!covers(spacing, Error(`${fees}${kept} || the PIN dialog with text spacing at its screen: text cut, shown whole nowhere on the page: p "Scegli"`)));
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
