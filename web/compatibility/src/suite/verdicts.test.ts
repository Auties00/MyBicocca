// From what the page finds to the red scenario: src/page's side is tested in a browser (its *.browser.test.ts files),
// and what is made of its answers here, without one. Each verdict is given a sound page and one with a fault.
// Without these a verdict that never fails left every check green that runs without a device.
import assert from 'node:assert/strict';
import { run, test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Layer } from '../config/schema.ts';
import type { Device } from '../devices/device.ts';
import { besideItsAnchor } from './layers.ts';
import { axeFailures, inspect } from './check.ts';
import { noAlerts } from './visit.ts';

/** A device whose page answers what is given: a value, or one after the other of a list of them, the last again. */
const answering = (answers: Record<string, unknown[]>) =>
	({
		info: { platform: 'desktop' },
		call: async (name: string) => {
			const left = answers[name];
			if (!left) throw Error(`not faked: ${name}`);
			return left.length > 1 ? left.shift() : left[0];
		}
	}) as unknown as Device;

test('a control that stays wrong fails, named, with its first look; one that comes right in time is right', async () => {
	const fine = { width: 390, height: 844 };
	assert.deepEqual(await inspect(answering({ inspect: [fine] }), '#pin'), fine);
	assert.deepEqual(await inspect(answering({ inspect: [{ violation: 'Missing #pin' }, fine] }), '#pin'), fine);
	await assert.rejects(
		inspect(answering({ inspect: [{ violation: 'Missing #pin' }, { violation: 'Control outside visible viewport', width: 390 }] }), '#pin'),
		{ message: '#pin: Control outside visible viewport ({"violation":"Control outside visible viewport","width":390}) (at the first look: {"violation":"Missing #pin"})' }
	);
	await assert.rejects(inspect(answering({ inspect: [{ violation: 'Horizontal page overflow' }] })), /^Error: the page: Horizontal page overflow \(/);
});

test('an error or alert on the page fails', async () => {
	await noAlerts(answering({ states: [{ errors: [] }] }), 'services');
	await assert.rejects(noAlerts(answering({ states: [{ errors: ['one', 'two'] }] }), 'services'), { message: 'services shows an error: one | two' });
});

test('what axe finds critical or serious fails, the rest is noted', async () => {
	const said: string[] = [];
	const t = { diagnostic: (line: string) => void said.push(line) } as unknown as TestContext;
	const issue = (rule: string, impact: string | null) => ({ rule, impact, nodes: [{ target: '#a', why: 'why' }, { target: '#b', why: 'why' }] });
	const axe = (found: object) => axeFailures(answering({ axe: [{ violations: [], inert: true, ...found }] }), t, 'services');
	assert.deepEqual(await axe({}), []);
	assert.deepEqual(said, []);
	assert.deepEqual(await axe({ violations: ['critical', 'serious', 'moderate', 'minor', null].map((impact) => issue('label', impact)) }), [
		'services: label (critical) #a [why], #b [why]',
		'services: label (serious) #a [why], #b [why]'
	]);
	assert.deepEqual(said.splice(0), ['moderate', 'minor', 'no impact'].map((impact) => `services: label (${impact}) #a [why], #b [why]`));
	// What a page hides stays in the keyboard's way where the browser has no `inert`.
	const hidden = { violations: [issue('aria-hidden-focus', 'serious')] };
	assert.equal((await axe(hidden)).length, 1);
	assert.deepEqual(await axe({ ...hidden, inert: false }), []);
	assert.equal(said.splice(0).length, 1);
	assert.deepEqual(await axe({ unsettled: 'still moving' }), []);
	assert.deepEqual(said, ['services: axe ran with the page still moving']);
});

test('a panel shown beside its anchor is whole in the window and next to it', async () => {
	const layer = { beside: { panel: '#panel', anchor: '#anchor' } } as unknown as Layer;
	const at = (panel: number[] | undefined, anchor: number[] | undefined = [400, 300, 600, 340]) =>
		besideItsAnchor(answering({ inspect: [{ rect: panel, left: 0, top: 0, width: 1280, height: 800 }, { rect: anchor }] }), layer);
	assert.equal(await besideItsAnchor(answering({}), {} as Layer), undefined, 'a layer with no panel asks nothing');
	for (const beside of [[610, 200, 990, 600], [10, 200, 390, 600], [400, 350, 780, 750], [400, 20, 780, 290]]) assert.equal(await at(beside), undefined, beside.join());
	// Firefox 162: 22 of the 380 pixels in the window. Chrome 133 to 138: a week to the right.
	assert.match((await at([1258, 200, 1638, 600])) ?? '', /^#panel is not whole in the window \(the panel at 1258,200,1638,600, its anchor at 400,300,600,340, the window 1280×800\)$/);
	assert.match((await at([800, 200, 1180, 600])) ?? '', /^#panel is not beside its anchor/);
	assert.match((await at([610, 400, 990, 700])) ?? '', /^#panel is not beside its anchor/, 'near on one side only');
	// A phone's sheet: nothing there to be beside.
	for (const none of [undefined, [0, 0, 0, 0]]) assert.equal(await at(none), undefined);
	assert.equal(await at([610, 200, 990, 600], undefined), undefined);
});

/** The scenarios of the real areas `only` names, on fixtures/verdicts.ts's page: each one's failure, or null. */
async function verdicts(only: string) {
	const saved = { ...process.env };
	process.env.MYBICOCCA_ONLY = only;
	delete process.env.NODE_TEST_CONTEXT;
	const all: Record<string, string | null> = {};
	try {
		for await (const event of run({ files: [fileURLToPath(new URL('./fixtures/verdicts.ts', import.meta.url))], isolation: 'process' })) {
			if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
			const { name, skip, details } = event.data as { name: string; skip?: string | boolean; details: { error?: { cause?: { message?: string } } } };
			all[name] = event.type === 'test:fail' ? (details.error?.cause?.message ?? 'failed') : skip === undefined ? null : `skipped: ${String(skip)}`;
		}
	} finally {
		process.env = saved;
	}
	return all;
}

test('the areas make a red scenario of each finding, and a green one of a sound page', async () => {
	const seen = await verdicts(
		'^(hover-only controls|paint|english|axe) services(/fees|/exams|/results|/deadlines)?$|^english dark |^layer event(-week)? 1280x800$|^forced colours$'
	);
	const alert = 'services/deadlines shows an error: ErrorState "Qualcosa \u00e8 andato storto"';
	const sizes = (...said: string[]) => ['390x844', '844x390', '820x1180', '1280x800'].flatMap((box) => said.map((one) => `${box}: ${one}`)).join(' | ');
	// Its words are drawn.test.ts's to hold.
	assert.match(seen['paint services/results'] ?? '', /^services\/results: the browser drew no text at all on the page: 0 of 8 lines drawn/);
	delete seen['paint services/results'];
	assert.deepEqual(seen, {
		'hover-only controls services': null,
		'hover-only controls services/fees': 'Shown only under hover: button.copy "Copia"',
		'hover-only controls services/exams': null,
		'hover-only controls services/results': null,
		'hover-only controls services/deadlines': alert,
		'paint services': null,
		'paint services/fees': 'font Inter 400 did not load',
		'paint services/exams': 'picture /teacher.jpg is broken',
		'paint services/deadlines': alert,
		'english services': null,
		'english services/fees': 'Italian left: Tasse, Scadenza',
		'english services/exams': "The page's language is it, not English",
		'english services/results': null,
		'english services/deadlines': alert,
		'axe services': null,
		'axe services/fees': sizes('label (critical) button.save [made up]', 'color-contrast (serious) button.save [made up]'),
		'axe services/exams': null,
		'axe services/results': sizes('aria-hidden-focus (serious) button.save [made up]'),
		'axe services/deadlines': alert,
		'english dark calendar?view=week': null,
		'english dark services': null,
		'english dark elearning/5101':
			'The page shows {"lang":"en","theme":"light","reducedMotion":true}, not {"lang":"en","theme":"dark","reducedMotion":true}',
		'english dark settings/security': 'axe: settings/security in English, dark: color-contrast (serious) button.save [made up]',
		'english dark map': 'english dark: Horizontal page overflow 1300 > 1280 at p.meta [the visible part 1280x800 of the window 1280x800]',
		'english dark services/mensa': null,
		'layer event 1280x800':
			'[data-event-details] is not whole in the window (the panel at 1200,200,1580,500, its anchor at 100,220,400,300, the window 1280\u00d7800)',
		'layer event-week 1280x800': null,
		// Every page and the dialog, each judged though one before it was wrong.
		'forced colours':
			'map in forced colours: Horizontal page overflow 1300 > 1280 at p.meta [the visible part 1280x800 of the window 1280x800] || the dialog in forced colours: Cut off text: footer [the visible part 1280x800 of the window 1280x800]'
	});
});
