// `crowded` (axe.ts) judged on axe's own findings, word for word as Safari 15.5 gave them on the upright iPhone
// ("axe layer event", runs axe0-155-1 and axe2-155-1), in a made-up page: no browser draws a sheet's button
// under the tab bar behind it as Safari 15.5's axe does.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { NodeResult } from 'axe-core';

type Box = { width: number; height: number };
const element = (name: string, box: Box = { width: 343, height: 52 }) => ({ name, getBoundingClientRect: () => box });
const own = new Set<unknown>();
const dialog = {
	contains: (e: unknown) => own.has(e),
	matches: (selector: string) => selector === ':modal'
};
Object.assign(globalThis, { document: { querySelectorAll: (css: string) => (css === 'dialog[open]' ? [dialog] : []) } });
const { crowded } = await import('./axe.ts');

const ofSheet = <T>(e: T) => (own.add(e), e);
const node = (target: unknown, size: unknown[], offset: unknown[]) =>
	({
		element: target,
		any: [
			{ id: 'target-size', data: { minSize: 24 }, relatedNodes: size.map((e) => ({ element: e })) },
			{ id: 'target-offset', data: { minOffset: 24 }, relatedNodes: offset.map((e) => ({ element: e })) }
		],
		all: [],
		none: []
	}) as unknown as NodeResult;

test("a sheet's full-width button that axe takes for covered by the tab bar behind, with the sheet's button above too close: it stands whole", () => {
	const apri = ofSheet(element('a[href="/elearning/5102"]'));
	const maps = ofSheet(element('a[rel="external noopener noreferrer"]'));
	const current = element('.current');
	const tab = element('a[href$="elearning"]');
	// target-size: partiallyObscured, 16.7 of 343 px, by .current and the tab; target-offset: 2 px from Maps.
	assert.equal(crowded(node(apri, [current, tab], [maps, current])), false);
});

test("what the sheet itself puts over its button, or a button of its own too small, stays a finding", () => {
	const link = ofSheet(element('#half-covered'));
	const cover = ofSheet(element('#cover'));
	const near = ofSheet(element('#near', { width: 20, height: 12 }));
	assert.equal(crowded(node(link, [cover], [near])), true, 'covered by the sheet itself, a neighbour of its own too close');
	const small = ofSheet(element('#small', { width: 16, height: 16 }));
	assert.equal(crowded(node(small, [element('.current')], [near])), true, 'its own box too small, a neighbour of the sheet too close');
});

test("neighbours that all lie behind the sheet are no neighbours; a target outside a modal dialog is axe's to judge", () => {
	const small = ofSheet(element('#small', { width: 16, height: 16 }));
	assert.equal(crowded(node(small, [], [element('.tabbar a')])), false, 'nothing of the sheet near it: it can be pressed');
	const outside = element('#outside', { width: 16, height: 16 });
	assert.equal(crowded(node(outside, [], [element('.tabbar a')])), true);
});
