import { describe, expect, it, vi } from 'vitest';
import { LEAVE_CAP_MS, LEAVE_GRACE_MS, LeaveHold } from './leaveHold.ts';

/** A hold on a clock and timers run by hand. */
function setup() {
	let time = 100_000;
	const timers = new Map<number, { run: () => void; ms: number }>();
	let next = 0;
	const hold = new LeaveHold({
		now: () => time,
		setTimer: (run, ms) => (timers.set(++next, { run, ms }), next),
		clearTimer: (timer) => void timers.delete(timer as number)
	});
	const runTimers = () => {
		for (const [id, timer] of [...timers]) {
			timers.delete(id);
			timer.run();
		}
	};
	return { hold, timers, runTimers, advance: (ms: number) => void (time += ms) };
}

describe('LeaveHold', () => {
	it('reports an end at once on a page that is not leaving', () => {
		const { hold, timers } = setup();
		const report = vi.fn();
		hold.end(report);
		expect(report).toHaveBeenCalledTimes(1);
		expect(timers.size).toBe(0);
	});

	it('drops an end held from beforeunload once the page has gone', () => {
		const { hold, timers, runTimers } = setup();
		const report = vi.fn();
		hold.leaving();
		hold.end(report, true);
		expect([...timers.values()].map((t) => t.ms)).toEqual([LEAVE_CAP_MS]);
		hold.hidden();
		runTimers();
		expect(report).not.toHaveBeenCalled();
	});

	it('reports a held end if the page is still shown at the cap', () => {
		const { hold, timers, runTimers, advance } = setup();
		const report = vi.fn();
		hold.leaving();
		advance(5_000);
		hold.end(report);
		expect([...timers.values()].map((t) => t.ms)).toEqual([LEAVE_CAP_MS - 5_000]);
		runTimers();
		expect(report).toHaveBeenCalledTimes(1);
	});

	it('reports a held end at a press or a key: a page taking input is not leaving', () => {
		const { hold, timers } = setup();
		const report = vi.fn();
		hold.leaving();
		hold.end(report);
		hold.staying();
		expect(report).toHaveBeenCalledTimes(1);
		expect(timers.size).toBe(0);
		// The leaving is over: the next end is reported at once.
		const next = vi.fn();
		hold.end(next);
		expect(next).toHaveBeenCalledTimes(1);
	});

	it('holds a going-away close with no beforeunload for the grace only', () => {
		const { hold, timers, runTimers } = setup();
		const report = vi.fn();
		hold.end(report, true);
		expect([...timers.values()].map((t) => t.ms)).toEqual([LEAVE_GRACE_MS]);
		runTimers();
		expect(report).toHaveBeenCalledTimes(1);
	});

	it('counts an end held as the page went once the back-forward cache shows it again', () => {
		const { hold } = setup();
		const report = vi.fn();
		hold.leaving();
		hold.end(report);
		hold.hidden();
		expect(hold.shown(true)).toBe(true);
		expect(hold.shown(true)).toBe(false);
		expect(report).not.toHaveBeenCalled();
	});

	it('counts an end that came while the page was gone, its request failing in the cache', () => {
		const { hold } = setup();
		const report = vi.fn();
		hold.hidden();
		hold.end(report);
		expect(report).not.toHaveBeenCalled();
		expect(hold.shown(true)).toBe(true);
	});

	it('counts nothing for a page shown again with nothing held, or loaded anew', () => {
		const { hold } = setup();
		hold.leaving();
		hold.hidden();
		expect(hold.shown(true)).toBe(false);
		hold.hidden();
		hold.end(vi.fn());
		expect(hold.shown(false)).toBe(false);
	});

	it('forgets what an earlier attempt left held or lost', () => {
		const { hold, timers, runTimers } = setup();
		const earlier = vi.fn();
		hold.leaving();
		hold.end(earlier);
		hold.reset();
		expect(timers.size).toBe(0);
		runTimers();
		expect(earlier).not.toHaveBeenCalled();
		hold.hidden();
		hold.end(earlier);
		hold.reset();
		expect(hold.shown(true)).toBe(false);
	});

	it('holds one end at a time, the latest', () => {
		const { hold, timers, runTimers } = setup();
		const first = vi.fn();
		const second = vi.fn();
		hold.leaving();
		hold.end(first);
		hold.end(second, true);
		expect(timers.size).toBe(1);
		runTimers();
		expect(first).not.toHaveBeenCalled();
		expect(second).toHaveBeenCalledTimes(1);
	});
});
