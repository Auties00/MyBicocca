import {
	AffluencesReservationState,
	type AffluencesAvailableResource,
	type AffluencesForecastSlot,
	type AffluencesLiveData,
	type AffluencesMyReservation,
	type AffluencesReservationToCancel,
	type AffluencesResourceTypeInfo,
	type AffluencesSiteCard,
	type AffluencesSiteDetails,
	type AffluencesWeekTimetable
} from '@mybicocca/data-api/affluences';
import { addDays, isIsoDate, type IsoDate } from '#lib/format/days.ts';
import { romeDate, romeWallClock } from '#lib/format/rome.ts';

/** The site of the university's library system, whose children are the bookable libraries. */
export const LIBRARY_ROOT_ID = '61aa6184-f707-4dbd-9acb-45ff4e20c6b7';

/** How long before the start the library accepts a check-in (observed on Android). */
export const CHECK_IN_LEAD_MINUTES = 10;

const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;

export type ReservationState = 'upcoming' | 'awaiting' | 'ongoing' | 'past' | 'other';

/** A seat booked with the linked Affluences account. */
export interface Reservation {
	id: number;
	library: string;
	/** The library's building, as "Ed. U6 Agorà". */
	place: string | null;
	seat: string;
	/** The seat's name before its description: "R 42" for "R 42 - Posto con presa elettrica". */
	seatShort: string;
	outlet: boolean;
	/** Epoch milliseconds, for comparing with now. */
	startsAt: number;
	endsAt: number;
	/** The same instants as the library's wall clock (Europe/Rome), for display. */
	start: Date;
	end: Date;
	note: string | null;
	/** The short code the library asks for: not a credential. */
	code: string | null;
	/** What cancels the booking; without it the app can't. */
	cancellationToken: string | null;
	state: ReservationState;
	/** Attendance was recorded at the library. */
	checkedIn: boolean;
}

const STATES: Record<string, ReservationState> = {
	[AffluencesReservationState.Upcoming]: 'upcoming',
	[AffluencesReservationState.AwaitingConfirmation]: 'awaiting',
	[AffluencesReservationState.Ongoing]: 'ongoing',
	[AffluencesReservationState.Past]: 'past'
};

const blankToNull = (value: string | null | undefined) => value?.trim() || null;

/** A seat's name before " - ": "R 100 - Posto con presa elettrica" is "R 100". */
function shortSeatName(name: string): string {
	return name.split(' -')[0].trim() || name;
}

/** The libraries say so in the seat's name. */
function hasOutlet(name: string): boolean {
	return /presa elettrica/i.test(name);
}

/** The building of a library without the "(Unimib)" every Bicocca site carries. */
export function cleanPlace(secondary: string | null | undefined): string | null {
	return blankToNull(secondary?.replace(/\s*\(unimib\)\s*$/i, ''));
}

/** The campus building a place names ("Ed. U6 Agorà" is "U6"), as the map looks it up. */
export function buildingReference(place: string | null): string | undefined {
	const match = /\bU\s?(\d{1,2})\b/i.exec(place ?? '');
	return match ? `U${Number(match[1])}` : undefined;
}

/** Affluences writes the country in French ("…, Milano, Italie"); every library is in Italy. */
export function cleanAddress(address: string | null): string | null {
	return blankToNull(address?.replace(/,\s*(italie|italia|italy)\s*$/i, ''));
}

/** An Italian landline in its usual groups: "+390264486251" reads "+39 02 6448 6251". */
export function phoneText(phone: string): string {
	const match = /^\+39(0\d)(\d{4})(\d{4})$/.exec(phone.replace(/\s+/g, ''));
	return match ? `+39 ${match[1]} ${match[2]} ${match[3]}` : phone;
}

/** A booking from the account's list; null when cancelled or without valid times. */
export function toReservation(wire: AffluencesMyReservation): Reservation | null {
	if (wire.state === AffluencesReservationState.Cancelled) return null;
	const startsAt = Date.parse(wire.startDateTime ?? '');
	const endsAt = Date.parse(wire.endDateTime ?? '');
	if (Number.isNaN(startsAt) || Number.isNaN(endsAt)) return null;
	const seat = wire.resourceName?.trim() ?? '';
	return {
		id: wire.reservationId,
		library: wire.siteName?.trim() ?? '',
		place: cleanPlace(wire.siteSecondaryName),
		seat,
		seatShort: shortSeatName(seat),
		outlet: hasOutlet(seat),
		startsAt,
		endsAt,
		start: romeDate(startsAt),
		end: romeDate(endsAt),
		note: blankToNull(wire.note),
		code: blankToNull(wire.reservationToken),
		cancellationToken: blankToNull(wire.cancellationToken),
		state: (wire.state && STATES[wire.state]) || 'other',
		checkedIn: wire.validated
	};
}

export function activeReservations(
	wires: readonly AffluencesMyReservation[],
	now: number
): Reservation[] {
	return wires
		.flatMap((wire) => toReservation(wire) ?? [])
		.filter((reservation) => !isOver(reservation, now))
		.sort((a, b) => a.startsAt - b.startsAt);
}

/** The bookings that are over, the latest first. */
export function pastReservations(
	wires: readonly AffluencesMyReservation[],
	now: number
): Reservation[] {
	return wires
		.flatMap((wire) => toReservation(wire) ?? [])
		.filter((reservation) => isOver(reservation, now))
		.sort((a, b) => b.startsAt - a.startsAt || b.endsAt - a.endsAt);
}

/** Over by the clock, or closed by the library before its time. */
export const isOver = (reservation: Reservation, now: number) =>
	reservation.endsAt <= now || reservation.state === 'past';

export const isOngoing = (reservation: Reservation, now: number) =>
	!isOver(reservation, now) && reservation.startsAt <= now;

export type CheckInPhase = 'early' | 'open' | 'ended';

/** Where `now` falls in the check-in window, which opens shortly before the start. */
export function checkInPhase(reservation: Reservation, now: number): CheckInPhase {
	if (now > reservation.endsAt || reservation.state === 'past') return 'ended';
	return now < reservation.startsAt - CHECK_IN_LEAD_MINUTES * MINUTE_MS ? 'early' : 'open';
}

/** When the check-in window opens, on the library's wall clock. */
export function checkInOpensAt(reservation: Reservation): Date {
	return romeDate(reservation.startsAt - CHECK_IN_LEAD_MINUTES * MINUTE_MS);
}

/** A bookable library of the university, with the occupancy its listing carries. */
export interface Library {
	id: string;
	name: string;
	place: string | null;
	picture: string | null;
	open: boolean | null;
	/** 0–100; only meaningful while open. */
	occupancy: number | null;
}

export function toLibrary(card: AffluencesSiteCard): Library {
	return {
		id: card.id,
		name: card.primaryName.trim(),
		place: cleanPlace(card.secondaryName),
		picture: card.pictures[0] ?? null,
		open: card.status?.isOpen ?? null,
		occupancy: card.liveAttendance?.occupancyPercentage ?? null
	};
}

/** The children of the library system that take bookings; a site that doesn't say is kept. */
export function bookableLibraries(cards: readonly AffluencesSiteCard[]): Library[] {
	return cards.filter((card) => card.booking?.hasBooking ?? true).map(toLibrary);
}

export type OccupancyLevel = 'low' | 'mid' | 'high';

/** How busy an occupancy reads: the thresholds Android colours green, amber and red. */
export function occupancyLevel(percent: number): OccupancyLevel {
	if (percent < 40) return 'low';
	return percent < 70 ? 'mid' : 'high';
}

/** Minutes of the day in "HH:mm", "HH:mm:ss" or "yyyy-MM-dd HH:mm:ss"; undefined otherwise. */
export function parseClock(text: string | null | undefined): number | undefined {
	const match = /(?:^|[ T])(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(text?.trim() ?? '');
	if (!match) return undefined;
	const hours = Number(match[1]);
	const minutes = Number(match[2]);
	return hours < 24 && minutes < 60 ? hours * 60 + minutes : undefined;
}

/** The day of a "yyyy-MM-dd HH:mm:ss" stamp. */
function dayOf(text: string | null | undefined): IsoDate | undefined {
	return /^(\d{4}-\d{2}-\d{2})/.exec(text?.trim() ?? '')?.[1];
}

/** "HH:mm" for minutes of the day, as Affluences reads and writes times. */
export function clockText(minutes: number): string {
	const wrapped = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
	return `${String(Math.floor(wrapped / 60)).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
}

/** When a site that is closed opens again, or when an open one closes. */
export interface StatusChange {
	day: IsoDate | undefined;
	minutes: number;
}

export interface LiveStatus {
	open: boolean;
	occupancy: number | null;
	closes: StatusChange | undefined;
	opens: StatusChange | undefined;
	/** The site's own sentence, in Italian, when no time is given. */
	text: string | null;
}

export function toLiveStatus(live: AffluencesLiveData): LiveStatus {
	const { status } = live;
	const change = (stamp: string | null): StatusChange | undefined => {
		const minutes = parseClock(stamp);
		return minutes === undefined ? undefined : { day: dayOf(stamp), minutes };
	};
	return {
		open: status.isOpen,
		occupancy: live.liveAttendance?.occupancyPercentage ?? null,
		closes: status.isOpen ? change(status.closingAt) : undefined,
		opens: status.isOpen ? undefined : change(status.openingAt),
		text: blankToNull(status.isOpen ? status.closingText : status.openingText)
	};
}

/** The library's wall clock when an answer came. */
export interface AnsweredAt {
	day: IsoDate;
	minutes: number;
	/** Still true of now; an older one, kept for a page without network, is not. */
	live: boolean;
}

/** How long an answer about this moment is true of it: it is asked for again every minute. */
const LIVE_MS = 5 * MINUTE_MS;

export function answeredAt(updatedAt: number, now: number): AnsweredAt {
	const { date, minutes } = romeWallClock(updatedAt);
	const live = Math.abs(now - updatedAt) < LIVE_MS && date === romeWallClock(now).date;
	return { day: date, minutes, live };
}

/** One slot of the day's forecast; slots differ in length. */
export interface ForecastSlot {
	start: number;
	end: number;
	occupancy: number;
}

function forecastSource(live: AffluencesLiveData): readonly AffluencesForecastSlot[] {
	const today = live.forecasts.find((day) => day.todayOffset === 0)?.forecasts;
	return today && today.length > 0 ? today : live.todayForecasts;
}

/**
 * Today's forecast, from now to closing: the day of the per-day forecasts whose offset is 0, else
 * `todayForecasts`. The whole-day summary (no hours) and slots without a figure are left out; a
 * slot without an end lasts until the next one.
 */
export function forecastSlots(live: AffluencesLiveData): ForecastSlot[] {
	const parsed = forecastSource(live)
		.flatMap((slot) => {
			const start = parseClock(slot.hourRange[0]);
			if (start === undefined || slot.occupancyPercentage === null) return [];
			const end = parseClock(slot.hourRange[1]);
			// A slot that ends at midnight lasts to the end of its day.
			return [{ start, end: end === 0 ? DAY_MINUTES : end, occupancy: slot.occupancyPercentage }];
		})
		.sort((a, b) => a.start - b.start);
	return parsed.map((slot, index) => {
		const next = parsed[index + 1]?.start;
		const end =
			slot.end !== undefined && slot.end > slot.start ? slot.end : (next ?? slot.start + 60);
		return { start: slot.start, end, occupancy: Math.max(0, Math.min(100, slot.occupancy)) };
	});
}

/** The day the forecast is about, as its hours say it, else the day it is listed under. */
export function forecastDay(live: AffluencesLiveData): IsoDate | undefined {
	const stamped = forecastSource(live).find((slot) => dayOf(slot.hourRange[0]));
	return (
		dayOf(stamped?.hourRange[0]) ?? dayOf(live.forecasts.find((day) => day.todayOffset === 0)?.day)
	);
}

export function slotAt(slots: readonly ForecastSlot[], minutes: number): number {
	return slots.findIndex((slot) => slot.start <= minutes && minutes < slot.end);
}

export interface OpeningRange {
	open: number;
	close: number;
}

export interface DayHours {
	day: IsoDate;
	today: boolean;
	ranges: OpeningRange[];
}

/** The week's opening hours; ranges that can't be read are dropped. */
export function weekHours(timetable: AffluencesWeekTimetable): DayHours[] {
	return timetable.entries.map((entry) => ({
		day: entry.day,
		today: entry.isToday,
		ranges: entry.openingHours.flatMap((range) => {
			const open = parseClock(range.openingHour);
			const close = parseClock(range.closingHour);
			return open === undefined || close === undefined ? [] : [{ open, close }];
		})
	}));
}

/**
 * The seven days from today, out of the weeks as Affluences keeps them, Monday to Sunday. Each week
 * is kept on its own: one from before may be the same as the other, and one alone may start later.
 */
export function weekAhead(days: readonly DayHours[], today: IsoDate): DayHours[] {
	const end = addDays(today, 7);
	return days
		.filter((item) => item.day >= today && item.day < end)
		.filter((item, index, all) => all.findIndex(({ day }) => day === item.day) === index)
		.sort((a, b) => a.day.localeCompare(b.day))
		.map((item) => ({ ...item, today: item.day === today }));
}

/** The status of this moment by the opening hours of this very day; undefined where they are not known. */
function statusByHours(
	hours: readonly DayHours[],
	{ date, minutes }: { date: IsoDate; minutes: number }
): LiveStatus | undefined {
	const today = hours.find((item) => item.day === date);
	if (!today) return undefined;
	/* Hours that end after midnight last to the end of their day. */
	const range = today.ranges.find(
		({ open, close }) => open <= minutes && (minutes < close || close <= open)
	);
	const first = (ranges: readonly OpeningRange[]) =>
		ranges.length > 0 ? Math.min(...ranges.map(({ open }) => open)) : undefined;
	let opens: StatusChange | undefined;
	if (!range) {
		let day = date;
		let next = first(today.ranges.filter(({ open }) => open > minutes));
		while (next === undefined) {
			day = addDays(day, 1);
			const later = hours.find((item) => item.day === day);
			if (!later) break;
			next = first(later.ranges);
		}
		opens = next === undefined ? undefined : { day, minutes: next };
	}
	return {
		open: range !== undefined,
		occupancy: null,
		closes: range && { day: date, minutes: range.close },
		opens,
		text: null
	};
}

/**
 * What can be said of a library at this moment. An answer is good until the closing or the opening it
 * names; without one still to come, only while it has just been given. After that the timetable
 * tells, where this very day is in it and the answer has not shown it wrong, and otherwise nothing
 * does.
 */
export function statusNow({
	status,
	answered,
	hours = [],
	now
}: {
	status: LiveStatus | undefined;
	answered: AnsweredAt | undefined;
	hours?: readonly DayHours[];
	now: { date: IsoDate; minutes: number };
}): LiveStatus | undefined {
	if (status && answered) {
		const until = status.closes ?? status.opens;
		const day = until?.day ?? answered.day;
		const comesAfter = (date: IsoDate, minutes: number) =>
			until !== undefined && (date < day || (date === day && minutes < until.minutes));
		const good = comesAfter(now.date, now.minutes);
		if (answered.live && (good || !comesAfter(answered.day, answered.minutes))) return status;
		if (good) return { ...status, occupancy: null, text: null };
		/* An unusual closing: the answer and the timetable disagree about the answer's own moment. */
		if (answered.day === now.date) {
			const then = statusByHours(hours, { date: answered.day, minutes: answered.minutes });
			const closes = status.closes?.minutes;
			if (then?.open !== status.open || (closes !== undefined && closes !== then.closes?.minutes)) {
				return undefined;
			}
		}
	}
	return statusByHours(hours, now);
}

/** What a library offers that the app has a word and an icon for. */
export type FacilityKind = 'accessibility' | 'power' | 'wifi' | 'ac' | 'study_room';
const FACILITIES: readonly string[] = [
	'accessibility',
	'power',
	'wifi',
	'ac',
	'study_room'
] satisfies FacilityKind[];

export interface Facility {
	/** Undefined for one only Affluences names. */
	kind: FacilityKind | undefined;
	name: string;
}

/** The library's facilities, each once; one without a name or a known kind says nothing. */
export function facilities(details: AffluencesSiteDetails): Facility[] {
	const list = details.services.flatMap((service): Facility[] => {
		const type = service.type.trim().toLowerCase();
		if (FACILITIES.includes(type)) return [{ kind: type as FacilityKind, name: type }];
		const name = service.name.trim();
		return name ? [{ kind: undefined, name }] : [];
	});
	return list.filter((item, index) => list.findIndex(({ name }) => name === item.name) === index);
}

export type ZoneColor =
	'red' | 'yellow' | 'green' | 'lilac' | 'blue' | 'orange' | 'carrel' | 'other';

/** Bicocca's zones are named after colours ("Posto zona ROSSA"), and the app honours them. */
const ZONE_KEYWORDS: ReadonlyArray<readonly [string, ZoneColor]> = [
	['ROSSA', 'red'],
	['GIALLA', 'yellow'],
	['VERDE', 'green'],
	['LILLA', 'lilac'],
	['BLU', 'blue'],
	['ARANCIO', 'orange'],
	['CARREL', 'carrel']
];

export function zoneColor(description: string): ZoneColor {
	const upper = description.toUpperCase();
	return ZONE_KEYWORDS.find(([keyword]) => upper.includes(keyword))?.[1] ?? 'other';
}

export interface Zone {
	id: number;
	/** Null when the site gives none: the page names it generically. */
	name: string | null;
	detail: string | null;
	color: ZoneColor;
}

const tidy = (text: string | null | undefined) => blankToNull(text?.replace(/\s+/g, ' '));

/** A bookable zone, in the server's order. */
export function toZone(type: AffluencesResourceTypeInfo): Zone {
	const name = tidy(type.description);
	return {
		id: type.resourceTypeId,
		name,
		detail: tidy(type.subdescription),
		color: zoneColor(name ?? '')
	};
}

export interface SeatSlot {
	start: number;
	bookable: number;
}

export interface Seat {
	id: number;
	name: string;
	/** The name before " - ": "R 100 - Posto con presa elettrica" is "R 100". */
	short: string;
	outlet: boolean;
	description: string | null;
	noteRequired: boolean;
	/** What the note is for ("Cognome e nome"); a seat with one asks for it. */
	noteLabel: string | null;
	phoneRequired: boolean;
	slots: SeatSlot[];
}

export function toSeat(resource: AffluencesAvailableResource): Seat {
	const name = resource.resourceName?.trim() ?? '';
	return {
		id: resource.resourceId,
		name,
		short: shortSeatName(name),
		outlet: hasOutlet(name),
		description: blankToNull(resource.description),
		noteRequired: resource.noteRequired,
		noteLabel: blankToNull(resource.noteDescription),
		phoneRequired: resource.userPhoneRequired,
		slots: resource.hours.flatMap((slot) => {
			const start = parseClock(slot.hour);
			return start === undefined ? [] : [{ start, bookable: slot.placesBookable }];
		})
	};
}

const collator = new Intl.Collator('it', { numeric: true, sensitivity: 'base' });

/** Seats with any slot, in natural order ("R 2" before "R 10"). */
export function toSeats(resources: readonly AffluencesAvailableResource[]): Seat[] {
	return resources
		.filter((resource) => resource.hours.length > 0)
		.map(toSeat)
		.sort((a, b) => collator.compare(a.short, b.short));
}

export interface StartTime {
	minutes: number;
	/** Seats bookable from this start for the chosen duration. */
	free: number;
}

/** The starts at which some seat is bookable, earliest first, with how many seats are. */
export function startTimes(seats: readonly Seat[]): StartTime[] {
	const counts = new Map<number, number>();
	for (const seat of seats) {
		for (const slot of seat.slots) {
			if (slot.bookable > 0) counts.set(slot.start, (counts.get(slot.start) ?? 0) + 1);
		}
	}
	return [...counts]
		.map(([minutes, free]) => ({ minutes, free }))
		.sort((a, b) => a.minutes - b.minutes);
}

export function isFreeAt(seat: Seat, start: number): boolean {
	return seat.slots.some((slot) => slot.start === start && slot.bookable > 0);
}

export function seatsAt(seats: readonly Seat[], start: number): Seat[] {
	return seats.filter((seat) => isFreeAt(seat, start));
}

/** The end of a booking as minutes of the day, wrapping past midnight. */
export function endMinutes(start: number, duration: number): number {
	return (start + duration) % DAY_MINUTES;
}

export function durationParts(duration: number): { hours: number; minutes: number } {
	return { hours: Math.floor(duration / 60), minutes: duration % 60 };
}

export function openDays(days: readonly string[]): IsoDate[] {
	return days.filter((day) => isIsoDate(day)).sort();
}

/** What an emailed cancellation link points to. */
export interface CancelPreview {
	day: IsoDate | undefined;
	start: number | undefined;
	end: number | undefined;
	library: string | null;
	/** The seat's short name, as the other pages show it. */
	seat: string | null;
	outlet: boolean;
	cancellable: boolean;
}

/** Affluences writes these as "28/10/2026" and "16h00". */
export function toCancelPreview(preview: AffluencesReservationToCancel): CancelPreview {
	const day = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(preview.reservationDay?.trim() ?? '');
	const iso = day ? `${day[3]}-${day[2]}-${day[1]}` : undefined;
	const clock = (text: string | null) => parseClock(text?.trim().replace(/h/i, ':'));
	const seat = blankToNull(preview.resourceName);
	return {
		day: isIsoDate(iso) ? iso : undefined,
		start: clock(preview.startTime),
		end: clock(preview.endTime),
		library: blankToNull(preview.siteName),
		seat: seat && shortSeatName(seat),
		outlet: seat !== null && hasOutlet(seat),
		cancellable: preview.cancellable
	};
}

/** The token of a cancellation link Affluences emails (`…/reservation/cancel?reservationToken=…`). */
export function cancelTokenOf(link: string): string | undefined {
	try {
		return new URL(link.trim()).searchParams.get('reservationToken')?.trim() || undefined;
	} catch {
		return undefined;
	}
}
