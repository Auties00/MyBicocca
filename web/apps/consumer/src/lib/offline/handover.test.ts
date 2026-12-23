import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Handover } from './handover.ts';

const never = () => new Promise<void>(() => {});

describe('Handover', () => {
	let waiting = false;
	let handover: Handover;
	const settled = async (held: Promise<unknown>) => {
		let done = false;
		void held.then(() => (done = true));
		await vi.advanceTimersByTimeAsync(3000);
		return done;
	};
	beforeEach(() => {
		vi.useFakeTimers();
		waiting = false;
		handover = new Handover(() => waiting);
		handover.inCharge = true;
	});
	afterEach(() => vi.useRealTimers());

	it('holds the worker until the work is done, and no timer after', async () => {
		expect(await settled(handover.hold(Promise.resolve()))).toBe(true);
		expect(await settled(handover.hold(never()))).toBe(false);
		await expect(handover.hold(Promise.reject(new Error('cut')))).rejects.toThrow('cut');
		expect(vi.getTimerCount()).toBe(1);
	});

	it('lets go of work that hangs, and stops it, once a newer version waits', async () => {
		const held = handover.hold(never());
		expect(await settled(held)).toBe(false);
		waiting = true;
		expect(await settled(held)).toBe(true);
		expect(handover.signal.aborted).toBe(true);
	});

	it('started after the newer version had come to wait, lets go at once', async () => {
		waiting = true;
		const held = handover.hold(never());
		expect(handover.signal.aborted).toBe(true);
		await held;
	});

	it('goes on while the one waiting is this very worker, until it is in charge', async () => {
		handover.inCharge = false;
		waiting = true;
		expect(await settled(handover.hold(never()))).toBe(false);
		expect(handover.signal.aborted).toBe(false);
	});
});
