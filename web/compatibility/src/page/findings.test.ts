// Each finding of the layout audit in the words people read and known reds match (config/known.ts). That the page gives
// these findings is audit.browser.test.ts's to hold, in the same words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isButtonAside, isMenuCut, isNote, sentence, type AuditFinding } from './findings.ts';

const at = 'button.save "Salva"';
const by = 'div.bar "Menu"';
const laid = { away: 119, laid: 569, scale: 0.975, shown: 450, asked: 0.975 };
const edges = { left: 760, right: 960, top: 40, bottom: 140 };
const seen = { left: 0, right: 846, top: 0, bottom: 600 };
const out = { rule: 'out-of-reach', at, place: { x: 0, y: -400, width: 100, height: 40 }, shown: { x: 0, y: 0, width: 390, height: 844 }, scrolled: 12 } as const;

const TOLD: { [Rule in AuditFinding['rule']]: [finding: AuditFinding & { rule: Rule }, says: string][] } = {
	missing: [[{ rule: 'missing', scope: '#nowhere' }, 'Missing #nowhere']],
	overflow: [
		[{ rule: 'overflow', width: 3000, window: 390, at: 'div.wide ""' }, 'Horizontal page overflow 3000 > 390 at div.wide ""'],
		[{ rule: 'overflow', width: 3000, window: 390 }, 'Horizontal page overflow 3000 > 390']
	],
	'wider-than-shown': [[{ rule: 'wider-than-shown', ...laid }, 'The page is laid out 119 px wider than the screen shows: 569 px at scale 0.975, 450 shown at the scale asked (0.975)']],
	'desktop-site-zoomed': [
		[{ rule: 'desktop-site-zoomed', away: 134, laid: 980, scale: 1, shown: 846, asked: 1 }, 'The desktop site, zoomed by the browser: 134 px a pan away, 980 px at scale 1.000, 846 shown at the scale asked (1)']
	],
	'off-screen': (['dialog', 'popover', 'button'] as const).map((what) => [
		{ rule: 'off-screen', what, at, edges, seen },
		`A ${what} off what the screen shows: button.save "Salva" (760 to 960 across, 40 to 140 down of 0 to 846 across, 0 to 600 down shown)`
	]),
	'sticks-to-still-box': [[{ rule: 'sticks-to-still-box', at }, 'Sticks to a box that does not scroll: button.save "Salva"']],
	'menu-under': [
		[{ rule: 'menu-under', at, by }, 'An open menu under something else: button.save "Salva" under div.bar "Menu"'],
		[{ rule: 'menu-under', at }, 'An open menu under something else: button.save "Salva" under nothing in the window']
	],
	'out-of-reach': [
		[out, 'Cannot be scrolled into view: button.save "Salva" (at 0,-400 100x40; shown 0,0 390x844; scrolled to 12)'],
		[{ ...out, undrawn: true }, 'Cannot be scrolled into view: button.save "Salva" (at 0,-400 100x40; shown 0,0 390x844; scrolled to 12) (the page drew no frame meanwhile)']
	],
	covered: [
		[{ rule: 'covered', at, by }, 'Covered: button.save "Salva" by div.bar "Menu"'],
		[{ rule: 'covered', at, undrawn: true }, 'Covered: button.save "Salva" by nothing (the page drew no frame meanwhile)'],
		[{ rule: 'covered', at, by, where: { y: 400, of: 844, scrolled: 10, furthest: 20, top: 0 } }, 'Covered: button.save "Salva" by div.bar "Menu" (at 400 of 844, scrolled 10 of 20, its top at 0)'],
		[{ rule: 'covered', at, where: { y: 400, of: 844, scrolled: 10, furthest: 20 } }, 'Covered: button.save "Salva" by nothing (at 400 of 844, scrolled 10 of 20)']
	],
	'narrow-strip': [
		[{ rule: 'narrow-strip', at, width: 7 }, 'Narrow, reached by its free strip: button.save "Salva", 7 px wide'],
		[{ rule: 'narrow-strip', at, width: 7, undrawn: true }, 'Narrow, reached by its free strip: button.save "Salva", 7 px wide (the page drew no frame meanwhile)']
	],
	'covered-again': [[{ rule: 'covered-again', at }, 'Covered again once the page has caught up: button.save "Salva"']],
	'split-word': [[{ rule: 'split-word', at }, 'A word split over lines: button.save "Salva"']],
	'cut-off': [[{ rule: 'cut-off', at }, 'Cut off text: button.save "Salva"']],
	'no-value': [
		[{ rule: 'no-value', word: 'NaN', at: 'p "NaN €"' }, 'A value the app did not have: "NaN" in p "NaN €"'],
		[{ rule: 'no-value', word: 'null', at, of: 'title', near: 'Pagato: null' }, 'A value the app did not have: "null" in the title of button.save "Salva": "Pagato: null"']
	],
	'no-value-in-title': [[{ rule: 'no-value-in-title', word: 'undefined', title: 'undefined · MyBicocca' }, 'A value the app did not have: "undefined" in the title of the page: "undefined · MyBicocca"']],
	'lost-colour': [
		[{ rule: 'lost-colour', property: 'background', used: 'tint(40% 20)', at }, 'A colour the browser threw away: background: tint(40% 20) on button.save "Salva"'],
		[{ rule: 'lost-colour', property: 'background', used: 'tint(40% 20)', at, pseudo: 'before' }, 'A colour the browser threw away: background: tint(40% 20) on ::before of button.save "Salva"']
	],
	'off-sheet': [[{ rule: 'off-sheet', at, left: 190, right: 234, of: 200 }, 'A button off the side of its sheet: button.save "Salva" (190 to 234 of 200)']],
	'end-hidden': [
		[{ rule: 'end-hidden', at, how: 'under the tab bar' }, 'The end of the page stays under the tab bar: button.save "Salva"'],
		[{ rule: 'end-hidden', at, how: 'cut off' }, 'The end of the page is cut off by its box: button.save "Salva"']
	],
	'end-under-bar': [[{ rule: 'end-under-bar', at, by }, 'The end of the page stays under a fixed bar: button.save "Salva" under div.bar "Menu"']],
	'ends-early': [[{ rule: 'ends-early', at, past: 31 }, 'The page ends 31px before its content: button.save "Salva"']],
	'tab-out': [[{ rule: 'tab-out', at }, 'A tab out of its bar: button.save "Salva"']],
	'tab-unnamed': [[{ rule: 'tab-unnamed', at }, 'A tab without a name: button.save "Salva"']],
	'tab-cut': [[{ rule: 'tab-cut', at }, 'A tab’s name cut short: button.save "Salva"']],
	'tabs-mixed': [[{ rule: 'tabs-mixed', unnamed: [at, by] }, 'Tabs with a name beside tabs without: button.save "Salva", div.bar "Menu"']],
	adrift: [
		[{ rule: 'adrift', at }, 'Fixed to the page, not to the window: button.save "Salva"'],
		[{ rule: 'adrift', at, bareToo: true }, 'Fixed to the page, not to the window: button.save "Salva" (a bare box beside the body moved along too)']
	],
	'heading-covered': [
		[{ rule: 'heading-covered', what: 'heading', at, by }, 'A heading that cannot be scrolled clear: button.save "Salva" under div.bar "Menu"'],
		[{ rule: 'heading-covered', what: 'line', at, by }, 'Part of a line by a heading that cannot be scrolled clear: button.save "Salva" under div.bar "Menu"']
	],
	'dead-square': [[{ rule: 'dead-square', at, size: [46, 13], of: [46, 48] }, 'A day answers in a part of its square only: button.save "Salva", 46x13 of 46x48']],
	unread: [
		[{ rule: 'unread', at: 'the tab bar', more: 0, why: 'TypeError: no box' }, 'The audit could not read the tab bar: TypeError: no box'],
		[{ rule: 'unread', at, more: 3, why: 'TypeError: no box' }, 'The audit could not read button.save "Salva" and 3 more: TypeError: no box']
	]
};

test('every finding is told in the words known reds and the report go by', () => {
	for (const [finding, says] of Object.values(TOLD).flat()) assert.equal(sentence(finding), says);
});

test('a control reached by its narrow strip and the desktop site zoomed are notes, every other finding fails', () => {
	const rules = Object.values(TOLD).flatMap((told) => told.slice(0, 1).map(([finding]) => finding));
	assert.deepEqual(rules.filter(isNote).map((finding) => finding.rule), ['desktop-site-zoomed', 'narrow-strip']);
});

test('what the calendars and their menus are judged by', () => {
	const told = (is: (finding: AuditFinding) => boolean) => [...new Set(Object.values(TOLD).flat().filter(([finding]) => is(finding)).map(([, says]) => says.split(':')[0]))];
	assert.deepEqual(told(isButtonAside), ['A button off what the screen shows', 'A button off the side of its sheet']);
	assert.deepEqual(told(isMenuCut), ['An open menu under something else', 'Cannot be scrolled into view']);
});
