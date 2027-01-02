import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flowParts, flows, layerParts, layers } from './scenarios.ts';

test('the parts of the flows hold every flow once, in its order', () => {
	assert.deepEqual(flowParts.flat().map((flow) => flow.name), flows.map((flow) => flow.name));
});

test('no part has half of all the steps: one that grows so is to be cut, before a slow device runs out of time in it', () => {
	const steps = flowParts.map((part) => part.reduce((sum, flow) => sum + flow.steps.length, 0));
	const all = steps.reduce((a, b) => a + b);
	for (const part of steps) assert.ok(part < all / 2, `${steps.join(', ')} steps`);
});

test('the two parts of the layers hold every layer once, in its order, and neither nearly all of them', () => {
	assert.deepEqual(layerParts.flat().map((layer) => layer.name), layers.map((layer) => layer.name));
	for (const part of layerParts) assert.ok(part.length >= layers.length / 4, `${part.length} of ${layers.length}`);
});
