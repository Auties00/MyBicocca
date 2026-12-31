import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flowParts, flows, layerParts, layers } from './scenarios.ts';

test('the two parts of the flows hold every flow once, in its order', () => {
	assert.deepEqual(flowParts.flat().map((flow) => flow.name), flows.map((flow) => flow.name));
});

test('neither part holds nearly all of them, nor all the sign-ins, which take the longest', () => {
	for (const part of flowParts) {
		assert.ok(part.length >= flows.length / 3, `${part.length} of ${flows.length}`);
		assert.ok(part.some((flow) => flow.prod) && part.some((flow) => !flow.prod));
	}
});

test('the two parts of the layers hold every layer once, in its order, and neither nearly all of them', () => {
	assert.deepEqual(layerParts.flat().map((layer) => layer.name), layers.map((layer) => layer.name));
	for (const part of layerParts) assert.ok(part.length >= layers.length / 4, `${part.length} of ${layers.length}`);
});
