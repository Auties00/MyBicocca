import { describe, expect, it, vi } from 'vitest';
import { startFailure, startWithNetwork } from './failure.ts';

it('only a browser without WebGL 2 is told that this device shows no map', () => {
	expect(startFailure(Object.assign(new Error(), { name: 'GPUInitializationError' }))).toBe(
		'device'
	);
	// The map's style or its code did not come, for one offline.
	expect(startFailure(new TypeError('Failed to fetch'))).toBe('start');
	expect(startFailure('anything else')).toBe('start');
});

describe('a map that could not start', () => {
	const online = (network: EventTarget) => network.dispatchEvent(new Event('online'));
	const settled = () => new Promise((done) => setTimeout(done));

	it('starts again when the network is back, and no more once it has started', async () => {
		const network = new EventTarget();
		const start = vi.fn(async () => start.mock.calls.length < 3);
		startWithNetwork(start, network);
		await settled();
		expect(start).toHaveBeenCalledTimes(1);
		for (const calls of [2, 3, 3]) {
			online(network);
			await settled();
			expect(start).toHaveBeenCalledTimes(calls);
		}
	});

	it('starts again also when the network came back before the start had failed', async () => {
		const network = new EventTarget();
		const start = vi.fn(async () => start.mock.calls.length < 2);
		startWithNetwork(start, network);
		online(network);
		await settled();
		expect(start).toHaveBeenCalledTimes(2);
	});

	it('waits no longer once its page has gone', async () => {
		const network = new EventTarget();
		const start = vi.fn(async () => true);
		const stop = startWithNetwork(start, network);
		await settled();
		stop();
		online(network);
		await settled();
		expect(start).toHaveBeenCalledTimes(1);
	});
});
