import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { Reservation } from '../model.ts';
import BookingItem from './BookingItem.svelte';

describe('a booking in the list', () => {
	const at = (time: string) => Date.parse(`2026-10-27T${time}:00Z`);
	const reservation = {
		id: 1,
		library: 'Biblioteca Centrale',
		place: null,
		seatShort: 'R 42',
		outlet: false,
		state: 'upcoming',
		startsAt: at('08:00'),
		endsAt: at('12:00'),
		start: new Date(2026, 9, 27, 9),
		end: new Date(2026, 9, 27, 13)
	} as unknown as Reservation;
	const html = (changes: Partial<Reservation> = {}) =>
		render(BookingItem, {
			props: { reservation: { ...reservation, ...changes }, now: at('10:00') }
		}).body;

	it('is under way between its start and its end', () => {
		expect(html()).toContain('In corso');
	});

	it('is over once the library closes it, even before its end', () => {
		expect(html({ state: 'past' })).not.toContain('In corso');
	});
});
