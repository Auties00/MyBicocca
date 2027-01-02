// The lowest control of a layer, gone between its marking and the look at it (lowest.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Device } from '../devices/device.ts';
import { lowestDrawn } from './lowest.ts';

/** A layer whose rows become `later` right after the lowest was marked; `stays`: the marked one is still in the page. */
function layer(rows: string[], later: string[], stays = false) {
	let now = rows;
	let marked: string | undefined;
	let looks = 0;
	const d = {
		call: async (name: string) => {
			if (name === 'lowest') return (marked = now.at(-1)) === undefined ? null : '[data-ci-lowest]';
			if (name === 'exists') return stays;
			assert.equal(name, 'saying');
			return marked ?? null;
		},
		locate: async () => {
			if (looks++) return;
			now = later;
			throw Error('[data-ci-lowest] is not drawn where it can be pressed: {"missing":true}');
		}
	};
	return { d: d as unknown as Pick<Device, 'call' | 'locate'>, looks: () => looks };
}

const MISSING = /is not drawn where it can be pressed/;

test('a control put anew in its place, saying the same, is looked for once more, and that is said', async () => {
	const { d, looks } = layer(['Cancellazione dal link', 'Esci'], ['Cancellazione dal link', 'Esci']);
	assert.match((await lowestDrawn(d))!, /"Esci".* put anew in its place/);
	assert.equal(looks(), 2);
});

test('a layer that closed, or lost its rows, stays the error it was', async () => {
	const { d, looks } = layer(['Cancellazione dal link', 'Esci'], []);
	await assert.rejects(lowestDrawn(d), MISSING);
	assert.equal(looks(), 1);
});

test('another row in its place stays the error it was', async () => {
	const { d, looks } = layer(['Cancellazione dal link', 'Esci'], ['Cancellazione dal link']);
	await assert.rejects(lowestDrawn(d), MISSING);
	assert.equal(looks(), 1);
});

test('a control still in the page and not seen on the screen stays the error it was', async () => {
	const { d, looks } = layer(['Esci'], ['Esci'], true);
	await assert.rejects(lowestDrawn(d), MISSING);
	assert.equal(looks(), 1);
});

test('a layer without a control has nothing to look for', async () => {
	assert.equal(await lowestDrawn(layer([], []).d), undefined);
});
