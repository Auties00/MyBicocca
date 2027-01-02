// Rome's wall clock on a machine elsewhere. The zone is set here, not left to the machine: on one in Rome the
// system's own Date would pass too.
process.env.TZ = 'Asia/Tokyo';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Date as RomeDate } from './romeDate.ts';

describe('the demo’s Date', () => {
	it('is made and read in Rome’s wall clock, in winter and in summer', () => {
		assert.equal(new Date(2026, 11, 30, 23, 59).toISOString(), '2026-12-30T14:59:00.000Z', 'this machine is elsewhere');
		const winter = new RomeDate(2026, 11, 30, 23, 59);
		assert.equal(winter.toISOString(), '2026-12-30T22:59:00.000Z');
		assert.equal(new RomeDate(2026, 6, 1, 0, 30).toISOString(), '2026-06-30T22:30:00.000Z');
		const read = [winter.getFullYear(), winter.getMonth(), winter.getDate(), winter.getDay(), winter.getHours(), winter.getMinutes(), winter.getTimezoneOffset()];
		assert.deepEqual(read, [2026, 11, 30, 3, 23, 59, -60]);
		assert.equal(winter.toDateString(), 'Wed Dec 30 2026');
		assert.equal(winter.toLocaleString('it-IT', { hour: '2-digit', minute: '2-digit' }), '23:59');
	});

	it('keeps the hour across the change of the clocks, and rolls a day over', () => {
		// 28 March 2027 has no 02:30, and 25 October 2026 has it twice.
		assert.equal(new RomeDate(2027, 2, 28, 1, 59).toISOString(), '2027-03-28T00:59:00.000Z');
		assert.equal(new RomeDate(2027, 2, 28, 3, 0).toISOString(), '2027-03-28T01:00:00.000Z');
		assert.equal(new RomeDate(2027, 2, 28, 2, 30).toISOString(), '2027-03-28T01:30:00.000Z');
		assert.equal(new RomeDate(2026, 9, 25, 1, 59).toISOString(), '2026-10-24T23:59:00.000Z');
		assert.equal(new RomeDate(2026, 9, 25, 3, 0).toISOString(), '2026-10-25T02:00:00.000Z');
		const day = new RomeDate(2026, 9, 24, 9);
		day.setDate(day.getDate() + 1);
		assert.equal(day.getHours(), 9);
		assert.equal(new RomeDate(2026, 11, 32).getMonth(), 0);
	});

	it('reads a time without a zone as Rome’s, and any other as it says', () => {
		for (const text of ['2026-12-30T23:59', '2026-12-30T23:59:00', '2026-12-30T23:59:00.000', '2026-12-30T22:59:00Z', '2026-12-31T07:59:00+09:00']) {
			assert.equal(new RomeDate(text).toISOString(), '2026-12-30T22:59:00.000Z', text);
			assert.equal(RomeDate.parse(text), Date.UTC(2026, 11, 30, 22, 59), text);
		}
		assert.equal(new RomeDate('2026-12-30').toISOString(), '2026-12-30T00:00:00.000Z');
		assert.ok(Number.isNaN(RomeDate.parse('domani')));
	});

	it('is a Date like any other for an instant', () => {
		assert.ok(new RomeDate() instanceof Date);
		assert.equal(new RomeDate(0).getTime(), 0);
		assert.equal(new RomeDate(new Date(5)).getTime(), 5);
		assert.equal(new RomeDate('2026-12-30T22:59:00Z').getDate(), 30);
		assert.ok(Number.isNaN(new RomeDate(NaN).getHours()));
		assert.equal(RomeDate.UTC(2026, 0), Date.UTC(2026, 0));
	});
});
