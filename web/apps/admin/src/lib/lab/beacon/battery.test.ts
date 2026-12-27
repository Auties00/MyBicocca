import type { Item } from '@mybicocca/lab-server/protocol';
import { describe, expect, it } from 'vitest';
import { estimate, isFlat, lasting, lifeDays, slotsOf, unheard } from './battery.ts';
import { idsOf } from './ids.ts';

type Fields = Item<'beacon'>['fields'];
const DAY = 86_400_000;
const fields = (over: Partial<Fields> = {}) =>
	({ label: 'B1', status: 'mounted', intervalMs: 1000, slots: ['UID'], ...over }) as Fields;

describe('the slots of a beacon', () => {
	it('are the ones that are set, or else those that were heard', () => {
		expect(slotsOf(fields({ slots: ['URL', 'UID'], frames: ['ibeacon'] }))).toEqual(['UID', 'URL']);
		expect(slotsOf(fields({ slots: [], frames: ['ibeacon', 'ed_uid'] }))).toEqual([
			'UID',
			'IBEACON'
		]);
		expect(slotsOf(fields({ slots: null, frames: null }))).toEqual([]);
	});

	it('are only missed once others were heard, and never for what phones cannot tell', () => {
		expect(unheard(fields({ frames: ['ed_uid'] }), 'TLM')).toBe(true);
		expect(unheard(fields({ frames: ['ed_uid'] }), 'UID')).toBe(false);
		expect(unheard(fields({ frames: ['ed_uid'] }), 'URL')).toBe(false);
		expect(unheard(fields({ frames: [] }), 'TLM')).toBe(false);
	});
});

describe('the battery', () => {
	it('lasts as long as the phone app says', () => {
		// 850 mAh at 23, 25.1 and 212 µA.
		expect(lifeDays(fields())).toBeCloseTo(1539.9, 1);
		expect(lifeDays(fields({ slots: ['UID', 'TLM'] }))).toBeCloseTo(1411, 0);
		expect(lifeDays(fields({ intervalMs: 200, slots: ['UID', 'IBEACON'] }))).toBeCloseTo(167.1, 1);
		expect(lifeDays(fields({ intervalMs: null }))).toBe(lifeDays(fields()));
		expect(lifeDays(fields({ slots: [] }))).toBeNull();
	});

	it('is estimated from when it went in', () => {
		const now = 2000 * DAY;
		const at = (days: number) => estimate(fields({ batteryResetAtMs: now - days * DAY }), now);
		expect(at(0)).toMatchObject({ left: 1, level: 'New' });
		expect(at(600)).toMatchObject({ level: 'Great' });
		expect(at(1200)).toMatchObject({ level: 'Low' });
		expect(at(1900)).toMatchObject({ left: 0, level: 'Dying' });
		expect(at(100)!.replaceByMs).toBeCloseTo(now + 1439.9 * DAY, -8);
		expect(estimate(fields(), now)).toBeNull();
	});

	it('is flat only by a measurement of this battery', () => {
		const reading = { beacon: 'b1', battMv: 2610, seenAtMs: 10 };
		expect(isFlat(fields(), reading)).toBe(true);
		expect(isFlat(fields({ batteryResetAtMs: 11 }), reading)).toBe(false);
		expect(isFlat(fields(), { ...reading, battMv: 3100 })).toBe(false);
		expect(isFlat(fields(), undefined)).toBe(false);
	});

	it('is told in years, months or days', () => {
		expect([1540, 167, 20].map(lasting)).toEqual([
			'about 4.2 years',
			'about 5 months',
			'about 20 days'
		]);
	});
});

it('takes the broadcast IDs apart', () => {
	const ids = { broadcastId: 'ed:00ff:01', otherIds: ['ib:0-0:14:7', 'something else', 'ed:'] };
	expect(idsOf(fields(ids))).toEqual({
		uids: [{ namespace: '00ff', instance: '01' }],
		ibeacons: [{ uuid: '0-0', major: '14', minor: '7' }]
	});
	expect(idsOf(fields())).toEqual({ uids: [], ibeacons: [] });
});
