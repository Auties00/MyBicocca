import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Handover } from './handover.ts';

const never = () => new Promise<void>(() => {});

describe('Handover', () => {
	let waiting: boolean | undefined = false;
	let handover: Handover;
	let told = 0;
	const settled = async (held: Promise<unknown>) => {
		let done = false;
		void held.then(() => (done = true));
		await vi.advanceTimersByTimeAsync(3000);
		return done;
	};
	beforeEach(() => {
		vi.useFakeTimers();
		waiting = false;
		told = 0;
		handover = new Handover(
			'2',
			() => waiting,
			() => told++
		);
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

	it.each(['3', '1'])(
		'takes the word of version %s, said twice too, where the browser says nothing',
		async (other) => {
			waiting = undefined;
			const held = handover.hold(never());
			expect(await settled(held)).toBe(false);
			handover.installed(other);
			handover.installed(other);
			expect(await settled(held)).toBe(true);
			expect(handover.signal.aborted).toBe(true);
			expect(handover.newer).toBe(true);
		}
	);

	it('does not heed it where the browser knows better, before it is in charge, or of itself', async () => {
		handover.installed('3');
		expect(await settled(handover.hold(never()))).toBe(false);
		waiting = undefined;
		handover.inCharge = false;
		handover.installed('3');
		handover.inCharge = true;
		for (const said of ['2', undefined, null, 3, { version: '3' }]) handover.installed(said);
		expect(await settled(handover.hold(never()))).toBe(false);
		expect(handover.signal.aborted).toBe(false);
	});

	it('hears of the one waiting though started again after its word, once a page asks that one', async () => {
		waiting = undefined;
		const next = new Handover(
			'3',
			() => undefined,
			() => handover.installed('3')
		);
		const held = handover.hold(never());
		expect(await settled(held)).toBe(false);
		next.asked(true);
		expect(await settled(held)).toBe(true);
		expect(next.inCharge).toBe(false);
	});

	it('says nothing when the one in charge is asked: no update waits', () => {
		handover.inCharge = false;
		handover.asked(false);
		expect(handover.inCharge).toBe(true);
		expect(told).toBe(0);
	});

	it('goes on while the one waiting is this very worker, until it is in charge', async () => {
		handover.inCharge = false;
		waiting = true;
		expect(await settled(handover.hold(never()))).toBe(false);
		expect(handover.signal.aborted).toBe(false);
	});
});
