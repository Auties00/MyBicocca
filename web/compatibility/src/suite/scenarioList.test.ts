// The list of every target's scenarios (scenarioList.ts) against what this tree registers.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { differences, kept, type Listed, pack, registered, unpack } from './scenarioList.ts';

const first = (lines: string[]) => lines.slice(0, 40).join('\n');

test('no scenario, target or order is lost against the list in the repository', async (t) => {
	const { lost, added } = differences(await kept(), await registered());
	if (added.length)
		t.diagnostic(`${added.length} new since scenarios.json was written (npm run scenarios -- --write):\n${first(added)}`);
	assert.equal(lost.length, 0, `${lost.length} lost; where that is meant, npm run scenarios -- --write\n${first(lost)}`);
});

describe('what counts as lost', () => {
	const before: Listed = { phone: ['a', 'b', 'c', 'd'], 'phone-part1': ['a', 'c'], 'phone-part2': ['b', 'd'], desktop: ['a', 'b'] };
	const change = (over: Listed) => differences(before, { ...before, ...over });

	test('nothing, when nothing changed', () => assert.deepEqual(change({}), { lost: [], added: [] }));
	test('a scenario gone from one target alone', () => assert.deepEqual(change({ desktop: ['a'] }).lost, ['desktop: "b"']));
	test('a whole target', () => {
		const { desktop: _, ...rest } = before;
		assert.deepEqual(differences(before, rest).lost, ['desktop: the whole target']);
	});
	test('another order', () => assert.deepEqual(change({ desktop: ['b', 'a'] }).lost, ['desktop: the order, from "a" on']));
	test('a name registered twice', () => assert.deepEqual(change({ desktop: ['a', 'b', 'b'] }).lost, ['desktop: "b" stands twice']));
	test('a scenario moved to another part while the target stayed the same', () =>
		assert.equal(change({ 'phone-part1': ['a', 'b'], 'phone-part2': ['c', 'd'] }).lost.length, 2));
	test('not a new scenario, though it moves every later one to another part', () =>
		assert.deepEqual(change({ phone: ['a', 'new', 'b', 'c', 'd'], 'phone-part1': ['a', 'b', 'd'], 'phone-part2': ['new', 'c'] }), {
			lost: [],
			added: ['phone: "new"']
		}));
	test('the file gives back what was put in it', () => assert.deepEqual(unpack(pack(before)), before));
});
