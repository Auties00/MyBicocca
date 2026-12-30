import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flowParts, flows } from './scenarios.ts';

test('the two parts of the flows hold every flow once, in its order', () => {
	assert.deepEqual(flowParts.flat().map((flow) => flow.name), flows.map((flow) => flow.name));
});

test('neither part holds nearly all of them, nor all the sign-ins, which take the longest', () => {
	for (const part of flowParts) {
		assert.ok(part.length >= flows.length / 3, `${part.length} of ${flows.length}`);
		assert.ok(part.some((flow) => flow.prod) && part.some((flow) => !flow.prod));
	}
});
