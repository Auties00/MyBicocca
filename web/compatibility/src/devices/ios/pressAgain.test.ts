import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PressMissed } from '../clicked.ts';
import { explanations, type PressKnown } from './pressAgain.ts';

const noClick = (mouseBeforeUp: boolean): PressMissed => ({ kind: 'noClick', why: '', down: 'a', up: 'a', onControl: true, mouseBeforeUp });
const first: PressKnown = { attempt: 0, firstTap: false, armed: 'd', hadFocus: false };
const second: PressKnown = { ...first, attempt: 1 };

test('a first press without its click is asked about by how it ended', () => {
	assert.deepEqual(explanations({ kind: 'elsewhere', why: '' }, first), ['moved']);
	assert.deepEqual(explanations({ kind: 'taken', why: '' }, first), ['taken']);
	assert.deepEqual(explanations({ kind: 'cancelled', why: '' }, first), ['lostFinger']);
	assert.deepEqual(explanations({ kind: 'failed', why: '' }, { ...first, firstTap: true }), []);
	assert.deepEqual(explanations(noClick(false), first), []);
	assert.deepEqual(explanations(noClick(false), { ...first, firstTap: true }), ['firstTap']);
});

test("the sign of a lost click is that rule's alone, the first tap's too, and the focus is asked about last", () => {
	assert.deepEqual(explanations(noClick(true), { ...first, firstTap: true }), ['lostClick', 'focused']);
	assert.deepEqual(explanations(noClick(true), { ...first, hadFocus: true }), ['lostClick']);
	assert.deepEqual(explanations(noClick(true), { ...first, armed: null }), ['focused'], 'a page that could not be asked');
});

test('a second press is never made again; only the focus can still say that it was made', () => {
	for (const missed of [{ kind: 'elsewhere', why: '' }, { kind: 'taken', why: '' }, { kind: 'cancelled', why: '' }, noClick(false)] as PressMissed[])
		assert.deepEqual(explanations(missed, { ...second, firstTap: true }), [], missed.kind);
	assert.deepEqual(explanations(noClick(true), second), ['focused']);
});
