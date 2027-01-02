import { render } from 'svelte/server';
import { expect, it } from 'vitest';
import { rowParts } from '#lib/testing/rows.ts';
import type { Booking, ExamCall } from '../model.ts';
import CallList from './CallList.svelte';
import CallsOverview from './CallsOverview.svelte';
import PastBookings from './PastBookings.svelte';

const now = new Date(2026, 9, 5, 12);
const call = (slug: string, closes: number) =>
	({
		slug,
		key: { courseOfStudyId: 1, activityId: 2, callId: slug.charCodeAt(0) },
		title: 'Fisica',
		kind: 'written',
		callType: 'final',
		description: null,
		date: new Date(2026, 9, 28, 9),
		timed: true,
		opensAt: new Date(2026, 8, 1),
		closesAt: new Date(2026, 9, closes)
	}) as unknown as ExamCall;
const calls = [call('a', 7), call('b', 24)];
const booking = {
	slug: 'c',
	key: { courseOfStudyId: 1, activityId: 2, callId: 3 },
	title: 'Fisica',
	kind: 'written',
	callType: 'final',
	at: new Date(2026, 9, 28, 11),
	timed: true,
	room: 'U4-08'
} as unknown as Booking;

it('a call about to close says so first in its line, as a booked one does; nothing at the row’s end repeats it', () => {
	const lists = [
		render(CallList, {
			props: {
				groups: [{ key: 'f', code: 'E1', title: 'Fisica', calls }],
				booked: [],
				href: () => '/a' as never,
				now
			}
		}),
		render(CallsOverview, {
			props: { calls, booked: [booking], href: () => '/a' as never, now } as never
		})
	].map(({ body }) => rowParts(body));
	for (const [rows, next] of [
		[lists[0], '09:00'],
		[lists[1], 'Esame scritto']
	] as const) {
		expect(rows[0].description.startsWith(`In chiusura ${next} `)).toBe(true);
		expect(rows[1].description).not.toContain('In chiusura');
		expect(rows.slice(0, 2).map(({ end }) => end)).toEqual(['', '']);
		for (const { arrows } of rows) expect(arrows).toEqual({ own: 1, drawn: 0 });
	}
	expect(lists[1][2].description).toMatch(/^Prenotato Esame scritto /);
	expect(lists[1][2].end).toBe('');
});

it('an exam without its result yet says so under its name, where the others have their grade at the end', () => {
	const past = (slug: string, published: boolean) =>
		({
			...booking,
			slug,
			published,
			grade: published ? { kind: 'numeric', value: 27, cumLaude: false } : { kind: 'unknown' }
		}) as unknown as Booking;
	const rows = rowParts(
		render(PastBookings, { props: { bookings: [past('a', true), past('b', false)] } }).body
	);
	expect(rows.map(({ description }) => description.includes('In attesa di esito'))).toEqual([
		false,
		true
	]);
	expect(rows.map(({ end }) => end.includes('27'))).toEqual([true, false]);
	for (const { arrows } of rows) expect(arrows).toEqual({ own: 1, drawn: 0 });
});
