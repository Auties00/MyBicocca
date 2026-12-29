import type { AffluencesLiveData } from '@mybicocca/data-api/affluences';
import { addDays, isIsoDate, weekdayIndex, type IsoDate } from '#lib/format/days.ts';
import {
	forecastDay,
	forecastSlots,
	type AnsweredAt,
	type DayHours,
	type ForecastSlot,
	type LiveStatus,
	type OpeningRange
} from './model.ts';

/*
 * How busy a library is through the week. Affluences only forecasts today, so the other days show
 * the forecast the app saw on that weekday, for up to four weeks. It is the same for everyone and
 * says nothing about the student, so the device keeps one copy for all accounts.
 */

const STORAGE_KEY = 'mybicocca:library-crowding';
const RETENTION_DAYS = 28;
const BUCKET_MINUTES = 30;
const DAY_MINUTES = 24 * 60;

/** The forecast of one day, kept for its weekday. */
export interface DayForecast {
	day: IsoDate;
	slots: ForecastSlot[];
}

/** The latest forecast of each weekday, Monday first. */
export type CrowdingHistory = readonly (DayForecast | undefined)[];

/** Half an hour of the chart; without a figure where no forecast covers its start. */
export interface CrowdingBucket {
	start: number;
	end: number;
	occupancy: number | null;
}

export interface Reading {
	index: number;
	occupancy: number;
	minutes: number;
	/** Of now; an older one is only shown with its day and time. */
	live: boolean;
}

export type CrowdingDay = { today: boolean } & (
	| { state: 'closed' | 'unavailable' }
	| {
			state: 'data';
			buckets: CrowdingBucket[];
			/** The day the forecast was made for. */
			source: IsoDate;
			/** How busy the open library was found, and the bucket and minute of it. */
			reading: Reading | undefined;
			peak: CrowdingBucket | undefined;
	  }
);

/** The day's opening hours cut into half hours, or the forecast's own span without them. */
export function halfHours(
	slots: readonly ForecastSlot[],
	ranges: readonly OpeningRange[] = []
): CrowdingBucket[] {
	const spans =
		ranges.length > 0
			? ranges.map(({ open, close }) => ({
					start: open,
					end: close === 0 && open > 0 ? DAY_MINUTES : close
				}))
			: slots;
	const start = Math.min(...spans.map((span) => span.start));
	const end = Math.max(...spans.map((span) => span.end));
	const buckets: CrowdingBucket[] = [];
	for (let at = start; at < end; at += BUCKET_MINUTES) {
		const covering = slots.find((slot) => slot.start <= at && at < slot.end);
		buckets.push({
			start: at,
			end: Math.min(at + BUCKET_MINUTES, end),
			occupancy: covering?.occupancy ?? null
		});
	}
	return buckets;
}

/**
 * The whole hours the time axis names, every one, two or three of them, each with the bucket it
 * falls in: a library that opens at 08:45 has no bucket starting at a whole hour.
 */
export function hourTicks(buckets: readonly CrowdingBucket[]): { index: number; time: number }[] {
	const hours = buckets.flatMap((bucket, index) => {
		const time = Math.ceil(bucket.start / 60) * 60;
		return time < bucket.end ? [{ index, time }] : [];
	});
	const step = hours.length <= 4 ? 1 : hours.length <= 9 ? 2 : 3;
	return hours.filter((_, index) => index % step === 0);
}

function busiest(buckets: readonly CrowdingBucket[]): CrowdingBucket | undefined {
	return buckets.reduce<CrowdingBucket | undefined>(
		(peak, bucket) =>
			bucket.occupancy !== null && bucket.occupancy > (peak?.occupancy ?? -1) ? bucket : peak,
		undefined
	);
}

function readingOf(
	status: LiveStatus | undefined,
	minutes: number,
	live: boolean,
	buckets: readonly CrowdingBucket[]
): Reading | undefined {
	const occupancy = status?.open ? status.occupancy : null;
	const index = buckets.findIndex((bucket) => bucket.start <= minutes && minutes < bucket.end);
	return index >= 0 && occupancy !== null ? { index, occupancy, minutes, live } : undefined;
}

/** The seven days of the chart, Monday first. The timetable outweighs an older forecast. */
export function crowdingWeek(input: {
	today: IsoDate;
	/** Minutes of the day on the library's clock. */
	now: number;
	status: LiveStatus | undefined;
	/** When the status came: it may be kept from before. */
	answered: AnsweredAt | undefined;
	forecast: DayForecast | undefined;
	hours: readonly DayHours[] | undefined;
	history: CrowdingHistory;
}): CrowdingDay[] {
	const { today, now, status, answered, forecast, hours, history } = input;
	const open = status?.open && answered?.day === today;
	return Array.from({ length: 7 }, (_, weekday): CrowdingDay => {
		const isToday = weekday === weekdayIndex(today);
		const fresh =
			isToday && forecast?.day === today && forecast.slots.length > 0 ? forecast : undefined;
		const ranges = hours?.find((item) => weekdayIndex(item.day) === weekday)?.ranges;
		if (ranges?.length === 0 && !fresh && !(isToday && open)) {
			return { today: isToday, state: 'closed' };
		}
		const known = fresh ?? history[weekday];
		const buckets = known ? halfHours(known.slots, ranges) : [];
		if (!known || buckets.length === 0) return { today: isToday, state: 'unavailable' };
		return {
			today: isToday,
			state: 'data',
			buckets,
			source: known.day,
			reading:
				answered?.day === (isToday ? today : known.day)
					? readingOf(status, answered.live ? now : answered.minutes, answered.live, buckets)
					: undefined,
			peak: busiest(buckets)
		};
	});
}

/** Affluences may send only the rest of the day: what the app knew of the day's start stays. */
function merge(old: DayForecast | undefined, fresh: DayForecast): DayForecast {
	if (old?.day !== fresh.day) return fresh;
	const from = Math.min(...fresh.slots.map((slot) => slot.start));
	const earlier = old.slots
		.filter((slot) => slot.start < from)
		.map((slot) => ({ ...slot, end: Math.min(slot.end, from) }));
	return { day: fresh.day, slots: [...earlier, ...fresh.slots] };
}

const isMinute = (value: unknown): value is number =>
	Number.isInteger(value) && (value as number) >= 0 && (value as number) <= DAY_MINUTES;

function readForecast(value: unknown): DayForecast | undefined {
	const { day, slots } = (value ?? {}) as Partial<DayForecast>;
	if (!isIsoDate(day) || !Array.isArray(slots)) return undefined;
	const valid = slots.filter(
		(slot) =>
			isMinute(slot?.start) &&
			isMinute(slot.end) &&
			slot.start < slot.end &&
			typeof slot.occupancy === 'number'
	);
	return valid.length > 0 ? { day, slots: valid } : undefined;
}

function readAll(today: IsoDate): Record<string, DayForecast[]> {
	let stored: unknown;
	try {
		stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
	} catch {
		return {};
	}
	if (typeof stored !== 'object' || stored === null) return {};
	const oldest = addDays(today, -RETENTION_DAYS);
	return Object.fromEntries(
		Object.entries(stored).flatMap(([siteId, days]) => {
			const kept = (Array.isArray(days) ? days : [])
				.map(readForecast)
				.filter((entry) => entry !== undefined)
				.filter((entry) => entry.day >= oldest);
			return kept.length > 0 ? [[siteId, kept]] : [];
		})
	);
}

/** What the device remembers of a library's week. */
export function crowdingHistory(siteId: string, today: IsoDate): CrowdingHistory {
	const history: (DayForecast | undefined)[] = Array.from({ length: 7 });
	for (const entry of readAll(today)[siteId] ?? []) history[weekdayIndex(entry.day)] = entry;
	return history;
}

/** The forecast in a live answer, dated by the answer itself and never by the device's clock. */
export function dayForecast(live: AffluencesLiveData): DayForecast | undefined {
	const day = forecastDay(live);
	const slots = forecastSlots(live);
	return day && slots.length > 0 ? { day, slots } : undefined;
}

/** Keeps today's forecast for the same weekday of the coming weeks. */
export function rememberForecast(siteId: string, live: AffluencesLiveData): void {
	const fresh = dayForecast(live);
	if (!fresh) return;
	const all = readAll(fresh.day);
	const sameWeekday = (entry: DayForecast) => weekdayIndex(entry.day) === weekdayIndex(fresh.day);
	const days = all[siteId] ?? [];
	all[siteId] = [
		...days.filter((entry) => !sameWeekday(entry)),
		merge(days.find(sameWeekday), fresh)
	];
	try {
		localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
	} catch {
		// Without storage only today is shown.
	}
}
