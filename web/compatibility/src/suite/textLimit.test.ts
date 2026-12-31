import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bodyFactor } from '../devices/ios/versions.ts';
import { NORMAL, TEXT_LIMIT, measureText, notHeldAtLimit, shortOfLimit, steadyRead, unchanged, untouched, widthGrowth, type Text } from './textLimit.ts';

test("the limit is the app's own (app.html)", () => {
	const app = readFileSync(new URL('../../../apps/consumer/src/app.html', import.meta.url), 'utf8');
	const [, largest, normal] = /if \(ios\) scale = Math\.min\((\d+), Math\.max\(\d+, Math\.round\(\(systemBody\(\) \/ 17\) \* (\d+)\)\)\) \/ \d+;/.exec(app) ?? [];
	assert.equal(Number(normal), NORMAL);
	assert.equal(Number(largest), TEXT_LIMIT * NORMAL);
	const [, fitted] = /scale = Math\.max\(1, Math\.min\(fitted, (\d+) \/ own\)\);/.exec(app) ?? [];
	assert.equal(Number(fitted), TEXT_LIMIT, 'on a page fitted to a narrow screen');
});

test('text that passes the limit must end at it, its letters grown as far', () => {
	assert.equal(shortOfLimit(26, 32, 1.231), undefined);
	assert.equal(shortOfLimit(32, 32, 1), undefined);
	assert.match(shortOfLimit(26, 30, 1.154)!, /1rem is 30 px, not the app's limit of 32 px/);
	assert.match(shortOfLimit(26, 34, 1.308)!, /1rem is 34 px/);
	assert.match(shortOfLimit(26, 32, 1)!, /1\.000 times as large, 1\.231 expected/);
	assert.match(shortOfLimit(32, 32, 0.9)!, /0\.900 times as large, 1\.000 expected/);
	assert.match(shortOfLimit(26, 32, undefined)!, /no text/);
});

test('letters are compared text by text, the middle one deciding', () => {
	assert.equal(widthGrowth({ a: 10, b: 20, c: 30, gone: 5 }, { a: 12, b: 20, c: 60, new: 9 }), 1.2);
	assert.equal(widthGrowth({ a: 10 }, { b: 10 }), undefined);
});

test('the system sizes the suite asks for pass the limit where the factor does', () => {
	const passes = (factor: number) => bodyFactor(factor) >= TEXT_LIMIT;
	assert.deepEqual([1.3, 2, (23 / 17) * 1.3, (23 / 17) * 2, (28 / 17) * 1.3, (28 / 17) * 2].map(passes), [false, false, false, true, true, true]);
});

test('text on Android may stay as large as it was at the limit alone', () => {
	const text = (root: number, letters: number, scale: number, ratio: number, wide = 320) => ({ root, widths: { Servizi: letters * scale }, high: letters * scale, scale, ratio, wide });
	// Firefox on a phone of 1440 px at 200% text: at 260% the same, at 400% as far as it zooms out.
	const at200 = text(32, 100, 4.5, 10);
	const held = (after: Text, before = at200, least = 1.1) => notHeldAtLimit(before, after, least);
	assert.equal(held(text(32, 100, 4.5, 12)), undefined);
	assert.equal(held(text(32, 100, 5, 20, 288), at200, 4 / 3), undefined);
	// The setting that never came: the page is the one it was.
	assert.match(held(at200)!, /the setting did not reach the page: 10 screen px in a CSS px, 10 before/);
	assert.match(held(text(32, 100, 4.5, 12, 360))!, /360 px wide, not one of 320 px fitted/, '1rem of 32 px for another reason');
	// From 130%, where the page was fitted already, to the limit.
	const at130 = text(18.55, 58, 2.25, 2.6);
	assert.equal(held(text(32, 100, 2.25, 5.2), at130), undefined);
	assert.match(held(text(18.55, 58, 2.25, 5.2), at130)!, /1rem is 18\.55 px, not the app's limit of 32 px/);
	assert.match(held(text(30, 94, 4.5, 12))!, /1rem is 30 px/);
	assert.match(held(text(34, 106, 4.5, 12))!, /1rem is 34 px/);
	assert.match(held(text(32, 80, 5.625, 12))!, /0\.800 times as large, 1\.000 expected/, 'letters that lag behind their 1rem');
	assert.match(held(text(32, 100, 4, 12))!, /400\.0 screen px high, less than the 450\.0 before/, 'a page shrunk further');
	assert.match(held({ ...at200, ratio: 12, widths: {} })!, /no text/);
});

test('the same page fitted anew may draw its text smaller on the screen, by that fit alone', () => {
	// Firefox 162, Android 10, a screen 300 CSS px wide at 4.8 screen px each: the 320 px page not yet
	// fitted (164.7 screen px) and then fitted (153.8), its text at the limit both times (CI run 52091081027).
	const page = (high: number, scale: number, ratio: number): Text => ({ root: 32, widths: { Servizi: 30 * scale }, high, scale, ratio, wide: 320 });
	const before = page(164.7, 4.8, 9.6);
	assert.equal(notHeldAtLimit(before, page(153.8, 4.5, 12.48), 1.3), undefined);
	// And the other way round (51976516744): larger after, as before this rule.
	assert.equal(notHeldAtLimit(page(153.9, 4.5, 9.6), page(164.6, 4.8, 12.48), 1.3), undefined);
	// Text smaller in the page's own px stays red, however the page is zoomed.
	assert.match(notHeldAtLimit(before, page(140, 4.5, 12.48), 1.3)!, /140\.0 screen px high, less than the 164\.7 before \(31\.1 and 34\.3 CSS px; the page zoomed 0\.938 times as much\)/);
	assert.match(notHeldAtLimit(before, page(164.7 * 0.9, 4.8, 12.48), 1.3)!, /148\.2 screen px high, less than the 164\.7 before \(30\.9 and 34\.3 CSS px; the page zoomed 1\.000/);
	// Zoomed out further than any fit of a 320 px page: red even with its text as high in CSS px.
	assert.match(notHeldAtLimit(before, page(164.7 * 0.85, 4.8 * 0.85, 12.48), 1.3)!, /the page zoomed 0\.850 times as much/);
	// And the setting that never came stays red first.
	assert.match(notHeldAtLimit(before, page(153.8, 4.5, 9.6), 1.3)!, /the setting did not reach the page/);
});

test('readings are unchanged only where all are there and the same', () => {
	assert.ok(unchanged([16, 16, 16.05]));
	for (const values of [[16, 16, 17], [16, null, 16], [null, null, null], []]) assert.ok(!unchanged(values), JSON.stringify(values));
});

test('a page is untouched by a text size only where nothing of it changed', () => {
	const at100: Text = { root: 16, widths: { Servizi: 90, Esami: 60 }, high: 48, ratio: 2.625, scale: 1, wide: 411 };
	assert.ok(untouched(at100, structuredClone(at100)));
	for (const change of [{ root: 18 }, { high: 49 }, { widths: { Servizi: 92, Esami: 62 } }, { ratio: 3 }, { scale: 1.1 }, { wide: 400 }, { widths: {} }] as Partial<Text>[])
		assert.ok(!untouched(at100, { ...at100, ...change }), JSON.stringify(change));
});

test('the height is read again while the zoom moves around it, and the zoom read before and after is kept', async () => {
	const seq = (values: number[]) => {
		let i = 0;
		return async () => values[Math.min(i++, values.length - 1)];
	};
	// Fitted anew during the first read: the zoom 4.8 then 4.5; the second read holds still at 4.5.
	assert.deepEqual(await steadyRead(seq([164.7, 153.8]), seq([4.8, 4.5, 4.5, 4.5])), { size: 153.8, zooms: [4.5, 4.5] });
	// Still at once: one read.
	assert.deepEqual(await steadyRead(seq([164.7]), seq([4.8, 4.8])), { size: 164.7, zooms: [4.8, 4.8] });
	// Never still: the third try, with both zooms to say so.
	assert.deepEqual(await steadyRead(seq([1, 2, 3, 4]), seq([1, 2, 3, 4, 5, 6, 7, 8])), { size: 3, zooms: [5, 6] });
});

test('the rule takes the zoom read around the text, not a later one: a page fitted anew afterwards stays green', async () => {
	// The same page both times, its lines 36.6 CSS px high: at 4.5 before; after the setting read at 4.21
	// all through, and fitted back to 4.5 just afterwards (a07edf1's case, ct/refit.mts).
	const page = (zoom: number, ratio: number, later = zoom) => {
		let zooms = 0;
		return measureText({
			high: async () => 36.6 * zoom,
			zoom: async () => (zooms++ < 2 ? zoom : later),
			window: async () => ({ ratio, wide: 320 }),
			root: async () => 32,
			widths: async () => ({ Servizi: 30 * zoom })
		});
	};
	const before = await page(4.5, 9.6);
	const after = await page(4.21, 12.48, 4.5);
	assert.deepEqual([after.scale, after.zooms], [4.21, [4.21, 4.21]]);
	assert.equal(notHeldAtLimit(before, after, 1.3), undefined);
	// Read as before this change, the height at 4.21 and the zoom and widths a call later at 4.5: red, the wave's figures.
	assert.match(notHeldAtLimit(before, { ...after, scale: 4.5, widths: { Servizi: 30 * 4.5 } }, 1.3)!, /154\.1 screen px high, less than the 164\.7 before \(34\.2 and 36\.6 CSS px; the page zoomed 1\.000/);
});
