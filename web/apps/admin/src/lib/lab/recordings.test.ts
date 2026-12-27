import type { Recording } from '@mybicocca/lab-server/protocol';
import { describe, expect, it } from 'vitest';
import { detailsOf, found, phoneOf, startOf, testOf, visitsOf } from './recordings.ts';

const NOON = new Date(2026, 11, 18, 12).getTime();

const recording = (over: Partial<Recording> = {}): Recording => ({
	id: 'r',
	name: '20261218-120000_A1_E5',
	venueRev: 7,
	size: 2_000_000,
	sha256: '0',
	uploadedAtMs: NOON + 3_600_000,
	uploadedBy: 'Phone A1',
	durationMs: null,
	setup: { test_id: 'E5-route=R1-dir=out-pace=normal-mode=hand-low', carry_mode: 'hand-low' },
	phone: { label: 'A1', model: 'SM-S928B', os: '16' },
	clock: { wall_ms: NOON },
	...over
});

describe('what was tested', () => {
	it('is read from the id', () => {
		expect(testOf(recording())).toEqual({
			title: 'E5, route R1',
			about: 'out, normal pace, hand-low'
		});
	});

	it('copes with ids that have no fields, or none at all', () => {
		const about = (setup: Record<string, unknown>) => testOf(recording({ setup }));
		expect(about({ test_id: 'E5-example' })).toEqual({ title: 'E5-example', about: '' });
		const older = { test_id: 'E4', template_fields: { d: '5', x: '1' } };
		expect(about(older)).toEqual({ title: 'E4, 5 m', about: 'x 1' });
		expect(about({})).toEqual({ title: null, about: '' });
		expect(about({ test_id: 7, template_fields: null }).title).toBe('7');
	});
});

it('names the phone by what is known of it', () => {
	const of = (phone: Record<string, unknown>) => {
		const { name, model } = phoneOf(recording({ phone }));
		return [name, model];
	};
	expect(of({ label: 'A1', model: 'SM-S928B' })).toEqual(['A1', 'Galaxy S24 Ultra']);
	expect(of({ model: 'SM-S928B' })).toEqual(['Galaxy S24 Ultra', null]);
	expect(of({ label: 'A1' })).toEqual(['A1', null]);
	expect(of({})).toEqual(['Unknown phone', null]);
});

it('leaves out what a recording does not say', () => {
	const bare = recording({ setup: {}, phone: {}, clock: { wall_ms: 0 }, venueRev: null });
	expect(detailsOf(bare).map(([name]) => name)).toEqual(['File name']);
	expect(startOf(bare)).toBeNull();
});

it('groups by day, newest first, using the upload time only when there is no other', () => {
	const day = 86_400_000;
	const visits = visitsOf([
		recording({ id: 'old', clock: { wall_ms: NOON - 3 * day } }),
		recording({ id: 'first' }),
		recording({ id: 'later', clock: { wall_ms: NOON + 60_000 } }),
		recording({ id: 'unknown', clock: {}, uploadedAtMs: NOON - 3 * day + 1 })
	]);
	expect(visits.map((v) => [v.day, ...v.recordings.map((r) => r.id)])).toEqual([
		['Friday 18 December 2026', 'later', 'first'],
		['Tuesday 15 December 2026', 'unknown', 'old']
	]);
	expect(visits[0].size).toBe(4_000_000);
});

it('is found by any words of it, in any order', () => {
	const r = recording();
	expect(found(r, 'ultra r1')).toBe(true);
	expect(found(r, '20261218-12')).toBe(true);
	expect(found(r, 'r2')).toBe(false);
	expect(found(r, '')).toBe(true);
});
