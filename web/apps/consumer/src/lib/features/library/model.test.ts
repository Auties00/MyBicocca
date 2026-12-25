import type {
	AffluencesAvailableResource,
	AffluencesForecastSlot,
	AffluencesLiveData,
	AffluencesMyReservation
} from '@mybicocca/data-api/affluences';
import { describe, expect, it } from 'vitest';
import { addDays, type IsoDate } from '#lib/format/days.ts';
import {
	activeReservations,
	answeredAt,
	buildingReference,
	cancelTokenOf,
	checkInPhase,
	cleanAddress,
	cleanPlace,
	endMinutes,
	facilities,
	forecastDay,
	forecastSlots,
	isOngoing,
	isOver,
	occupancyLevel,
	parseClock,
	pastReservations,
	seatsAt,
	startTimes,
	statusNow,
	toCancelPreview,
	toReservation,
	toSeats,
	weekAhead,
	zoneColor
} from './model.ts';

function reservation(overrides: Partial<AffluencesMyReservation> = {}): AffluencesMyReservation {
	return {
		reservationId: 1,
		resourceId: 10,
		resourceName: ' R 42 - Posto con presa elettrica ',
		siteName: 'Biblioteca Centrale',
		siteSecondaryName: 'Ed. U6 Agorà (Unimib)',
		siteTimeZone: 'Europe/Rome',
		reservationToken: 'A7K2',
		cancellationToken: 'cancel-1',
		personCount: 1,
		note: '  ',
		startDateTime: '2026-10-28T14:00:00.000Z',
		endDateTime: '2026-10-28T16:30:00.000Z',
		requestDateTime: null,
		state: 'UPCOMING',
		validated: false,
		confirmationMandatory: false,
		userValidation: false,
		ticketPayload: null,
		...overrides
	};
}

describe('toReservation', () => {
	it('shows UTC times on the library clock and tidies the names', () => {
		const booking = toReservation(reservation());
		expect(booking).toMatchObject({
			library: 'Biblioteca Centrale',
			place: 'Ed. U6 Agorà',
			seat: 'R 42 - Posto con presa elettrica',
			seatShort: 'R 42',
			outlet: true,
			note: null,
			code: 'A7K2',
			state: 'upcoming'
		});
		expect(booking?.start.getHours()).toBe(15);
		expect(booking?.end.getMinutes()).toBe(30);
	});

	it('leaves out cancelled and undated bookings', () => {
		expect(toReservation(reservation({ state: 'CANCELLED' }))).toBeNull();
		expect(toReservation(reservation({ startDateTime: null }))).toBeNull();
		expect(toReservation(reservation({ endDateTime: 'soon' }))).toBeNull();
	});

	it('knows a booking whose attendance was recorded', () => {
		expect(toReservation(reservation())?.checkedIn).toBe(false);
		expect(toReservation(reservation({ validated: true }))?.checkedIn).toBe(true);
	});
});

describe('pastReservations', () => {
	it('keeps the bookings that are over, the latest first, without the cancelled ones', () => {
		const now = Date.parse('2026-10-28T16:30:00Z');
		const day = (reservationId: number, date: string, overrides = {}) =>
			reservation({
				reservationId,
				startDateTime: `2026-10-${date}T08:00:00Z`,
				endDateTime: `2026-10-${date}T12:00:00Z`,
				...overrides
			});
		const list = pastReservations(
			[
				day(1, '20'),
				day(2, '29'),
				reservation({ reservationId: 3 }),
				day(4, '27', { state: 'CANCELLED' }),
				day(5, '27'),
				day(6, '27', { endDateTime: '2026-10-27T13:00:00Z' })
			],
			now
		);
		expect(list.map((item) => item.id)).toEqual([3, 6, 5, 1]);
	});
});

describe('activeReservations', () => {
	it('keeps the bookings not over yet, soonest first', () => {
		const now = Date.parse('2026-10-28T15:00:00Z');
		const list = activeReservations(
			[
				reservation({
					reservationId: 1,
					startDateTime: '2026-10-29T08:00:00Z',
					endDateTime: '2026-10-29T12:00:00Z'
				}),
				reservation({ reservationId: 2 }),
				reservation({
					reservationId: 3,
					startDateTime: '2026-10-27T08:00:00Z',
					endDateTime: '2026-10-27T12:00:00Z'
				})
			],
			now
		);
		expect(list.map((item) => item.id)).toEqual([2, 1]);
	});
});

describe('checkInPhase', () => {
	const booking = toReservation(reservation());
	if (booking === null) throw new Error('fixture');

	it('opens ten minutes before the start and closes at the end', () => {
		expect(checkInPhase(booking, Date.parse('2026-10-28T13:49:00Z'))).toBe('early');
		expect(checkInPhase(booking, Date.parse('2026-10-28T13:50:00Z'))).toBe('open');
		expect(checkInPhase(booking, Date.parse('2026-10-28T16:30:00Z'))).toBe('open');
		expect(checkInPhase(booking, Date.parse('2026-10-28T16:31:00Z'))).toBe('ended');
	});
});

describe('a booking the library closed early', () => {
	it('is over before its time', () => {
		const early = reservation({ state: 'PAST' });
		const during = Date.parse('2026-10-28T15:00:00.000Z');
		expect(activeReservations([early], during)).toEqual([]);
		expect(pastReservations([early], during)).toHaveLength(1);
		expect(checkInPhase(toReservation(early)!, during)).toBe('ended');
		expect(isOver(toReservation(early)!, during)).toBe(true);
		expect(isOngoing(toReservation(early)!, during)).toBe(false);
		expect(isOngoing(toReservation(reservation())!, during)).toBe(true);
	});
});

describe('weekAhead', () => {
	it('starts today, runs into next week and marks today by the clock', () => {
		const days = Array.from({ length: 14 }, (_, index) => ({
			day: `2026-11-${String(index + 2).padStart(2, '0')}`,
			today: index === 0,
			ranges: []
		}));
		const ahead = weekAhead([...days].reverse(), '2026-11-06');
		expect(ahead.map((item) => item.day.slice(-2))).toEqual([
			'06',
			'07',
			'08',
			'09',
			'10',
			'11',
			'12'
		]);
		expect(ahead.map((item) => item.today)).toEqual([true, ...Array(6).fill(false)]);
	});

	const week = (monday: IsoDate) =>
		Array.from({ length: 7 }, (_, index) => ({
			day: addDays(monday, index),
			today: false,
			ranges: []
		}));

	it('lists a day once when last week kept this one as the next', () => {
		const ahead = weekAhead([...week('2026-10-26'), ...week('2026-10-26')], '2026-10-26');
		expect(ahead.map((item) => item.day)).toEqual(week('2026-10-26').map((item) => item.day));
	});

	it('leaves out the same weekdays of the week after when only that week is known', () => {
		const ahead = weekAhead(week('2026-11-02'), '2026-10-28');
		expect(ahead.map((item) => item.day)).toEqual(['2026-11-02', '2026-11-03']);
	});
});

describe('statusNow', () => {
	const open = {
		open: true,
		occupancy: 40,
		closes: { day: '2026-10-27', minutes: 22 * 60 },
		opens: undefined,
		text: null
	};
	const shut = {
		open: false,
		occupancy: null,
		closes: undefined,
		opens: { day: '2026-10-28', minutes: 8 * 60 + 30 },
		text: null
	};
	const given = (live: boolean) => ({ day: '2026-10-27', minutes: 605, live });
	const at = (date: IsoDate, hours: number, minutes = 0) => ({
		date,
		minutes: hours * 60 + minutes
	});
	const stamp = (date: IsoDate, hours: number) => ({ day: date, minutes: hours * 60 });
	const day = (date: IsoDate, ...ranges: [number, number][]) => ({
		day: date,
		today: false,
		ranges: ranges.map(([from, to]) => ({ open: from * 60, close: to * 60 }))
	});

	it('takes an answer just given as it is', () => {
		const now = at('2026-10-27', 10, 6);
		expect(statusNow({ status: open, answered: given(true), now })).toBe(open);
	});

	it('trusts an older answer until the closing it names, but not how full it was', () => {
		const older = { status: open, answered: given(false) };
		expect(statusNow({ ...older, now: at('2026-10-27', 21, 59) })).toEqual({
			...open,
			occupancy: null
		});
		expect(statusNow({ ...older, now: at('2026-10-27', 22) })).toBeUndefined();
		expect(statusNow({ ...older, now: at('2026-10-28', 10) })).toBeUndefined();
	});

	it('trusts an older closed answer until the opening it names', () => {
		const older = { status: shut, answered: given(false) };
		expect(statusNow({ ...older, now: at('2026-10-28', 8, 29) })).toEqual(shut);
		expect(statusNow({ ...older, now: at('2026-10-28', 8, 30) })).toBeUndefined();
	});

	it('does not outlive its closing, however new the answer', () => {
		const status = { ...open, closes: { day: '2026-10-27', minutes: 606 } };
		const now = at('2026-10-27', 10, 6);
		expect(statusNow({ status, answered: given(true), now })).toBeUndefined();
	});

	it('takes a new answer whose time had passed when it came', () => {
		const status = { ...shut, opens: { day: '2026-10-27', minutes: 9 * 60 } };
		const now = at('2026-10-27', 10, 6);
		expect(statusNow({ status, answered: given(true), now })).toBe(status);
		expect(statusNow({ status, answered: given(false), now })).toBeUndefined();
	});

	it('leaves a timetable that the last answer contradicts', () => {
		const hours = [day('2026-10-27', [9, 22])];
		const unusual = { ...shut, opens: undefined, text: 'Chiusura straordinaria' };
		const early = { ...open, closes: { day: '2026-10-27', minutes: 18 * 60 } };
		const answered = given(false);
		const [morning, evening] = [at('2026-10-27', 10, 40), at('2026-10-27', 18, 5)];
		expect(statusNow({ status: unusual, answered, hours, now: morning })).toBeUndefined();
		expect(statusNow({ status: early, answered, hours, now: evening })).toBeUndefined();
	});

	it('follows the timetable through a break the answer knew of', () => {
		const hours = [day('2026-10-27', [9, 13], [14, 22])];
		const status = { ...open, closes: { day: '2026-10-27', minutes: 13 * 60 } };
		const said = (now: { date: IsoDate; minutes: number }) =>
			statusNow({ status, answered: given(false), hours, now })?.open;
		expect(said(at('2026-10-27', 13, 10))).toBe(false);
		expect(said(at('2026-10-27', 14, 5))).toBe(true);
	});

	it('says nothing from an older answer without hours', () => {
		const status = { ...open, closes: undefined, text: 'Aperta' };
		const now = at('2026-10-27', 10, 40);
		expect(statusNow({ status, answered: given(false), now })).toBeUndefined();
	});

	it('goes on with the timetable of this very day', () => {
		const hours = [
			day('2026-10-27', [9, 13], [14, 22]),
			day('2026-10-28'),
			day('2026-10-29', [9, 13])
		];
		const said = (now: { date: IsoDate; minutes: number }) => {
			const status = statusNow({ status: undefined, answered: undefined, hours, now });
			return status && [status.open, status.closes ?? status.opens];
		};
		expect(said(at('2026-10-27', 8))).toEqual([false, stamp('2026-10-27', 9)]);
		expect(said(at('2026-10-27', 12, 59))).toEqual([true, stamp('2026-10-27', 13)]);
		expect(said(at('2026-10-27', 13))).toEqual([false, stamp('2026-10-27', 14)]);
		expect(said(at('2026-10-27', 22))).toEqual([false, stamp('2026-10-29', 9)]);
		expect(said(at('2026-10-29', 13))).toEqual([false, undefined]);
		expect(said(at('2026-10-30', 10))).toBeUndefined();
	});
});

describe('answeredAt', () => {
	const at = Date.parse('2026-10-27T09:05:00Z');

	it('is live for a few minutes, then only says when it was', () => {
		expect(answeredAt(at, at + 60_000)).toEqual({ day: '2026-10-27', minutes: 605, live: true });
		expect(answeredAt(at, at + 5 * 60_000).live).toBe(false);
		expect(answeredAt(at, at + 24 * 3_600_000)).toEqual({
			day: '2026-10-27',
			minutes: 605,
			live: false
		});
	});

	it('is not live once the day has turned', () => {
		const late = Date.parse('2026-10-27T22:59:00Z');
		expect(answeredAt(late, late + 2 * 60_000).live).toBe(false);
	});
});

describe('facilities', () => {
	it('knows the usual ones, keeps the name of the others and says each once', () => {
		const services = [
			{ type: ' WIFI ', name: 'Rete' },
			{ type: 'wifi', name: 'Wi-Fi' },
			{ type: 'lockers', name: ' Armadietti ' },
			{ type: 'lockers', name: ' ' }
		];
		expect(facilities({ services, infos: [] })).toEqual([
			{ kind: 'wifi', name: 'wifi' },
			{ kind: undefined, name: 'Armadietti' }
		]);
	});
});

describe('occupancyLevel', () => {
	it('reads green below 40 and red from 70', () => {
		expect(occupancyLevel(39)).toBe('low');
		expect(occupancyLevel(40)).toBe('mid');
		expect(occupancyLevel(69)).toBe('mid');
		expect(occupancyLevel(70)).toBe('high');
	});
});

describe('parseClock', () => {
	it('reads times alone and inside stamps', () => {
		expect(parseClock('08:30')).toBe(510);
		expect(parseClock('2026-10-27 22:00:00')).toBe(1320);
		expect(parseClock('9:05:00')).toBe(545);
		expect(parseClock('25:00')).toBeUndefined();
		expect(parseClock(null)).toBeUndefined();
	});
});

function slot(range: string[] | null, occupancy: number | null): AffluencesForecastSlot {
	return {
		hourRange: range ?? [],
		flow: null,
		flowEvolution: null,
		occupancyPercentage: occupancy,
		occupancyEvolution: null,
		waitingTimeMinutes: null,
		waitingTimeEvolution: null
	};
}

function live(
	today: AffluencesForecastSlot[],
	fallback: AffluencesForecastSlot[] = []
): AffluencesLiveData {
	return {
		status: {
			isOpen: true,
			openingText: null,
			openingAt: null,
			closingText: null,
			closingAt: null,
			isOpeningSoon: null,
			isClosingSoon: null
		},
		notices: [],
		liveAttendance: null,
		todayForecasts: fallback,
		forecasts: [{ day: '2026-10-27', todayOffset: 0, forecasts: today }]
	};
}

describe('forecastSlots', () => {
	it('drops the day summary and keeps each slot its own length', () => {
		const slots = forecastSlots(
			live([
				slot(null, 45),
				slot(['2026-10-27 14:30:00', '2026-10-27 17:30:00'], 60),
				slot(['2026-10-27 13:30:00', '2026-10-27 14:00:00'], 45),
				slot(['2026-10-27 18:00:00'], null)
			])
		);
		expect(slots).toEqual([
			{ start: 810, end: 840, occupancy: 45 },
			{ start: 870, end: 1050, occupancy: 60 }
		]);
	});

	it('lets a slot without an end last until the next, and falls back to today’s list', () => {
		const slots = forecastSlots(
			live(
				[],
				[
					slot(['2026-10-27 09:00:00'], 20),
					slot(['2026-10-27 10:00:00', '2026-10-27 10:30:00'], 30)
				]
			)
		);
		expect(slots[0]).toEqual({ start: 540, end: 600, occupancy: 20 });
	});

	it('ends at midnight only when the answer says so', () => {
		const ends = (end: string) =>
			forecastSlots(live([slot(['2026-10-27 22:00:00', end], 5)]))[0].end;
		expect(ends('2026-10-28 00:00:00')).toBe(1440);
		expect(ends('later')).toBe(1380);
	});

	it('is dated by its own hours, else by the day it is listed under', () => {
		expect(forecastDay(live([slot(null, 5), slot(['2026-10-26 09:00:00'], 5)]))).toBe('2026-10-26');
		expect(forecastDay(live([slot(['09:00'], 5)]))).toBe('2026-10-27');
	});
});

function resource(
	id: number,
	name: string,
	hours: Array<[string, number]>
): AffluencesAvailableResource {
	return {
		resourceId: id,
		resourceName: name,
		resourceTypeId: 518,
		granularityMinutes: 60,
		timeSlotCount: hours.length,
		staticTimeSlot: false,
		noteAvailable: true,
		noteRequired: true,
		noteDescription: 'Cognome e nome',
		description: null,
		descriptionHtml: null,
		capacity: 0,
		siteTimeZone: 'Europe/Rome',
		userNameRequired: false,
		userPhoneRequired: false,
		userNameAvailable: false,
		userPhoneAvailable: false,
		timeBeforeReservationsClosed: null,
		minPlacesPerReservation: null,
		maxPlacesPerReservation: null,
		imageUrl: null,
		slotsState: null,
		hours: hours.map(([hour, bookable]) => ({
			hour,
			state: null,
			granularityMinutes: 60,
			personCount: 0,
			placesAvailable: bookable,
			placesBookable: bookable
		}))
	};
}

describe('seats and start times', () => {
	const seats = toSeats([
		resource(3, 'R 10', [
			['08:30', 1],
			['09:30', 0]
		]),
		resource(1, 'R 2 - Posto con presa elettrica', [
			['08:30', 1],
			['09:30', 1]
		]),
		resource(2, 'R 1', [])
	]);

	it('orders seats naturally, drops those without slots and reads the outlet', () => {
		expect(seats.map((seat) => seat.short)).toEqual(['R 2', 'R 10']);
		expect(seats[0].outlet).toBe(true);
		expect(seats[0].noteLabel).toBe('Cognome e nome');
	});

	it('offers the starts some seat is free at, counting the free seats', () => {
		expect(startTimes(seats)).toEqual([
			{ minutes: 510, free: 2 },
			{ minutes: 570, free: 1 }
		]);
		expect(seatsAt(seats, 570).map((seat) => seat.id)).toEqual([1]);
	});

	it('ends a stay past midnight on the next day’s clock', () => {
		expect(endMinutes(23 * 60, 120)).toBe(60);
	});
});

describe('names', () => {
	it('matches the colour Bicocca names its zones after', () => {
		expect(zoneColor('Posto zona  VERDE - Celle A-E')).toBe('green');
		expect(zoneColor('Posto zona ROSSA ')).toBe('red');
		expect(zoneColor('Carrels')).toBe('carrel');
		expect(zoneColor('Sala lettura')).toBe('other');
	});

	it('tidies places, addresses and finds the campus building', () => {
		expect(cleanPlace('Ed. U8 Asclepio (Unimib)')).toBe('Ed. U8 Asclepio');
		expect(cleanPlace('  ')).toBeNull();
		expect(cleanAddress("1 Piazza dell'Ateneo Nuovo, 20126 Milano, Italie")).toBe(
			"1 Piazza dell'Ateneo Nuovo, 20126 Milano"
		);
		expect(buildingReference('Ed. U6 Agorà')).toBe('U6');
		expect(buildingReference('Sede di Monza')).toBeUndefined();
	});
});

describe('toCancelPreview', () => {
	it('reads the link’s day and its "16h00" times', () => {
		expect(
			toCancelPreview({
				reservationDay: '28/10/2026',
				startTime: '16h00',
				endTime: '18h30',
				duration: '02h30',
				siteName: 'Biblioteca Centrale',
				resourceName: 'R 42 - Posto con presa elettrica',
				state: 'confirmed',
				cancellable: true,
				staticTimeSlot: false
			})
		).toEqual({
			day: '2026-10-28',
			start: 960,
			end: 1110,
			library: 'Biblioteca Centrale',
			seat: 'R 42',
			outlet: true,
			cancellable: true
		});
	});

	it('finds the token in a pasted link, and nothing in anything else', () => {
		expect(
			cancelTokenOf(' https://affluences.com/it/reservation/cancel?reservationToken=abc123 ')
		).toBe('abc123');
		expect(cancelTokenOf('https://affluences.com/it/reservation/cancel')).toBeUndefined();
		expect(cancelTokenOf('abc123')).toBeUndefined();
	});
});
