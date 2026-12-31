// Which scenario runs once more, after a touch on iOS had no answer (devices/ios/touchBound.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeviceFault } from '../devices/device.ts';
import { noAnswer } from '../devices/fixtures/platforms.ts';
import { isDeath, ranAgainFor } from './context.ts';

test('only a stall on iOS, by its class, runs once more: once per scenario, three times per job', () => {
	const still = noAnswer('mobile: tap', 60_000, { silent: true });
	assert.ok(isDeath(still), 'the browser is started again at once');
	assert.deepEqual(ranAgainFor(still, 'ios', 1, 0), { stillFor: 80 });
	assert.deepEqual(ranAgainFor(still, 'ios', 1, 2), { stillFor: 80 });
	assert.match((ranAgainFor(still, 'ios', 1, 3) as { refused: string }).refused, /fourth scenario of this job: only 3 run once more/);
	assert.match((ranAgainFor(still, 'ios', 2, 0) as { refused: string }).refused, /stood still again in the scenario run once more/);
	assert.equal(ranAgainFor(still, 'android', 1, 0), undefined);
	assert.equal(ranAgainFor(still, 'desktop', 1, 0), undefined);
	// The browser hung while the simulator answered; a fault of the device side; a scenario over its time; words alone.
	assert.equal(ranAgainFor(noAnswer('mobile: tap', 60_000, { answered: 400 }), 'ios', 1, 0), undefined);
	assert.equal(ranAgainFor(new DeviceFault('Safari\'s page menu shows no Page Zoom'), 'ios', 1, 0), undefined);
	assert.equal(ranAgainFor(Object.assign(Error('The scenario took longer than 15 minutes: it was given up'), { name: 'GivenUp' }), 'ios', 1, 0), undefined);
	assert.equal(ranAgainFor(Error('ran again: the simulator stood still for 80 s'), 'ios', 1, 0), undefined);
	const named = Object.assign(Error('mobile: tap: XCTest gave no answer'), { name: 'SimulatorStill', stillFor: 80 });
	assert.equal(ranAgainFor(named, 'ios', 1, 0), undefined, 'by its class, not its name');
});
