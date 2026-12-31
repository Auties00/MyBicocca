// The page found on an iOS screen by its marks (IosDevice.pagePlace); what is judged by it: suite/pagePlace.test.ts.
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { device } from './fixtures/laggingScreen.ts';

test('marks that stay on the screen after they were erased fail the look: the next picture would count them as text', async () => {
	await assert.rejects(device(0, () => true, [], false).pagePlace!(), /the placing marks stayed on the screen after they were erased/);
	// A screen that only lags is waited for.
	assert.ok((await device(2, () => true).pagePlace!()).place);
});
