import { describe, expect, it } from 'vitest';
import { bookingDay, bookingStatus, bookingZoneName, seatLabel } from './format.ts';
import type { Reservation } from './model.ts';

const START = Date.parse('2026-10-28T14:00:00Z');
const MINUTE = 60_000;
const booking = {
	library: 'Biblioteca Centrale',
	place: null,
	seatShort: 'R 42',
	startsAt: START,
	endsAt: START + 60 * MINUTE,
	state: 'upcoming'
} as Reservation;

describe('bookingStatus', () => {
	const at = (minutes: number) => bookingStatus(booking, START + minutes * MINUTE);

	it('follows the booking from the plan to its end', () => {
		expect(at(-11)).toBe('In programma');
		expect(at(-10)).toBe('Tra poco');
		expect(at(0)).toBe('In corso');
		expect(at(61)).toBe('Conclusa');
	});

	it('is over once the library says so', () => {
		expect(bookingStatus({ ...booking, state: 'past' }, START)).toBe('Conclusa');
	});
});

describe('bookingZoneName', () => {
	it('names the zone the seat tells', () => {
		expect(bookingZoneName(booking)).toBe('Zona Rossa');
		expect(bookingZoneName({ ...booking, seatShort: 'Carrel 3' })).toBeUndefined();
	});
});

describe('seatLabel', () => {
	it('says seat before a bare code only', () => {
		expect(seatLabel('R 42')).toBe('Posto R 42');
		expect(seatLabel('Posto 101')).toBe('Posto 101');
		expect(seatLabel('Carrel 3')).toBe('Carrel 3');
		expect(seatLabel('')).toBe('');
	});
});

describe('bookingDay', () => {
	it('names today and tomorrow, and dates the rest, before and after', () => {
		const now = Date.parse('2026-10-28T10:00:00Z');
		expect(bookingDay(new Date(2026, 9, 28, 16), now)).toBe('Oggi');
		expect(bookingDay(new Date(2026, 9, 29, 9), now)).toBe('Domani');
		expect(bookingDay(new Date(2026, 9, 27, 9), now)).toBe('Mar 27 ott');
		expect(bookingDay(new Date(2026, 10, 4, 9), now)).toBe('Mer 4 nov');
	});
});
