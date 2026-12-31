// The process tests' suite (MYBICOCCA_TEST_SUITE, after the real start.test.ts): per
// MYBICOCCA_FIXTURE_CASE, a browser that dies once per configuration, a scenario that hangs until the job
// is stopped, or one that goes on using the browser until the stop closes it.
import { setTimeout as delay } from 'node:timers/promises';
import { area, context, scenario } from '../context.ts';
import type { FakeDevice } from './devices.ts';

area(() => {
	if (process.env.MYBICOCCA_FIXTURE_CASE === 'restarts') {
		// Defined first, kept back to the end (ScenarioOptions.last).
		scenario('kept for last', async (_t, c) => {
			await c.device.open('kept for last');
		}, { last: () => true });
		scenario('dies', async (_t, c) => {
			// The browser itself (the scenario holds a lease of it) dies under the scenario.
			(context().device as unknown as FakeDevice).dead = true;
			await c.device.open('after death');
		});
		scenario('after', async (_t, c) => {
			await c.device.open('after');
		});
	}
	// The device is lost in the second, in the first wave only.
	if (process.env.MYBICOCCA_FIXTURE_CASE?.startsWith('lost')) {
		scenario('told', async (_t, c) => {
			await c.device.open('told');
			throw Error('a fault of the app');
		});
		scenario('loses it', async (_t, c) => {
			await c.device.open('loses it');
			if (process.env.MYBICOCCA_FIXTURE_CASE === 'lost') (context().device as unknown as FakeDevice).dead = true;
			await c.device.open('still there');
		});
		scenario('after', async (_t, c) => {
			await c.device.open('after');
		});
	}
	if (process.env.MYBICOCCA_FIXTURE_CASE === 'cut') {
		scenario('dies by itself', async (_t, c) => {
			(context().device as unknown as FakeDevice).dead = true;
			await c.device.open('after death');
		});
		scenario('cut short', async (_t, c) => {
			await c.device.open('cut short');
			for (;;) {
				await c.device.call('url', []);
				await delay(50);
			}
		});
	}
	if (process.env.MYBICOCCA_FIXTURE_CASE === 'policies')
		scenario('after the policies', async (_t, c) => {
			await c.device.open('after the policies');
		});
	if (process.env.MYBICOCCA_FIXTURE_CASE === 'deadline')
		scenario('after the deadline', async (_t, c) => {
			await c.device.open('after the deadline');
		});
	if (process.env.MYBICOCCA_FIXTURE_CASE === 'hang')
		scenario('hangs', async (_t, c) => {
			await c.device.open('hanging');
			await delay(10 * 60_000);
		});
});
