/*
 * Booking a seat once (bookings.ts), over the real vault and locks on storage in memory. Affluences' answers
 * are made up.
 */
import { AffluencesError, type AffluencesMyReservation } from '@mybicocca/data-api/affluences';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { beforeSent, NetworkError } from '#lib/api/errors.ts';
import { forgetSent } from '#lib/data/sendOnce.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { romeInstant } from '#lib/format/rome.ts';
import { memoryLocks, memoryStorage, resetMemoryStorage } from '#lib/testing/memoryStorage.ts';
import type { LibraryLink } from './account.svelte.ts';
import { bookOnce, bookings, isSettled, type BookedSeat } from './bookings.ts';
import { siteDate } from './format.ts';

vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	...(await import('#lib/testing/memoryStorage.ts')).memoryIdb()
}));

const EMAIL = 'student@example.org';
const DAY = '2096-10-28';
const createReservation = vi.fn();
const getMyReservations = vi.fn();
const scope = {
	account: { id: 'a', username: EMAIL },
	api: { affluences: { reservations: { createReservation }, account: { getMyReservations } } }
} as unknown as SessionScope;
const link = { email: EMAIL, auth: {}, expired: false } as unknown as LibraryLink;
const request = {
	siteId: 's',
	seatId: 1,
	day: DAY,
	start: 600,
	duration: 120,
	note: null,
	phone: null
} as const;
const seat = (over: Partial<BookedSeat> = {}): BookedSeat => ({
	library: 'Centrale',
	place: null,
	zone: 'Sala',
	seat: 'R 42',
	start: siteDate(DAY, 600),
	end: siteDate(DAY, 720),
	duration: 120,
	email: EMAIL,
	linked: true,
	...over
});
const answer = (over: object = {}) => ({
	reservationId: 9,
	success: null,
	userValidation: null,
	email: null,
	...over
});
/** A booking in the student's list. */
const listed = (name: string, minutes: number) =>
	({
		reservationId: 9,
		resourceName: name,
		startDateTime: new Date(romeInstant(siteDate(DAY, minutes))).toISOString(),
		endDateTime: new Date(romeInstant(siteDate(DAY, minutes + 120))).toISOString()
	}) as AffluencesMyReservation;
const open = async () => (await bookings.unanswered('a')).map(({ what }) => what);

beforeEach(() => {
	resetMemoryStorage();
	forgetSent('a');
	createReservation.mockReset();
	getMyReservations.mockReset().mockResolvedValue({ results: [] });
	Object.defineProperty(navigator, 'locks', { value: memoryLocks(), configurable: true });
});

describe('booking a seat', () => {
	it('sends one while another is under way, whose answer is its own', async () => {
		let come!: (value: object) => void;
		createReservation.mockReturnValueOnce(new Promise((resolve) => (come = resolve)));
		const first = bookOnce(scope, link, request, seat());
		await vi.waitFor(() => expect(createReservation).toHaveBeenCalledOnce());
		await expect(bookOnce(scope, link, request, seat({ seat: 'R 43' }))).rejects.toMatchObject({
			name: 'SentAlreadyError',
			underway: true
		});
		come(answer());
		expect(await first).toEqual({ state: 'booked', id: 9 });
		expect(createReservation).toHaveBeenCalledOnce();
		expect(await open()).toEqual([]);
	});

	it.each([
		['no answer', () => Promise.reject(new NetworkError('made up'))],
		['a word not known', () => Promise.resolve(answer({ success: 'something_new' }))]
	])('keeps one that got %s, as its page shows it, until the student was told', async (_, said) => {
		createReservation.mockImplementationOnce(said).mockResolvedValue(answer());
		expect(await bookOnce(scope, link, request, seat())).toMatchObject({ state: 'unclear' });
		expect(await open()).toEqual([seat()]);
		await expect(bookOnce(scope, link, request, seat())).rejects.toMatchObject({ underway: false });
		expect(createReservation).toHaveBeenCalledOnce();
		const told = await bookings.unanswered('a');
		expect(told[0]!.until).toBe(romeInstant(seat().end));
		expect(await bookOnce(scope, link, request, seat(), told)).toMatchObject({ state: 'booked' });
	});

	it('keeps nothing of one that never left: it can be sent again at once', async () => {
		const never = beforeSent(new NetworkError('Offline', { offline: true }));
		createReservation.mockRejectedValueOnce(never).mockResolvedValue(answer());
		await expect(bookOnce(scope, link, request, seat())).rejects.toMatchObject({
			error: { kind: 'offline' }
		});
		expect(await open()).toEqual([]);
		expect(await bookOnce(scope, link, request, seat())).toMatchObject({ state: 'booked' });
	});

	it('is booked though its answer was lost, once the list has that seat at that time', async () => {
		createReservation.mockRejectedValue(new NetworkError('made up'));
		getMyReservations.mockResolvedValue({ results: [listed('R 43', 600), listed('R 42', 780)] });
		expect(await bookOnce(scope, link, request, seat())).toMatchObject({ state: 'unclear' });
		const told = await bookings.unanswered('a');
		getMyReservations.mockResolvedValue({ results: [listed('R 42', 600)] });
		const again = await bookOnce(scope, link, request, seat(), told);
		expect(again).toEqual({ state: 'booked', id: 9 });
	});

	it('keeps one whose page was closed before the answer', async () => {
		createReservation.mockReturnValue(new Promise(() => undefined));
		void bookOnce(scope, link, request, seat());
		await vi.waitFor(() => expect(createReservation).toHaveBeenCalledOnce());
		Object.defineProperty(navigator, 'locks', { value: memoryLocks(), configurable: true });
		expect(await open()).toEqual([seat()]);
	});

	it.each([
		[
			'refused',
			() => Promise.reject(new AffluencesError(new ApiFailure(400, 'resource_not_available', 'x')))
		],
		['waiting for the email', () => Promise.resolve(answer({ userValidation: true }))]
	])('keeps none that is %s', async (_, said) => {
		createReservation.mockImplementation(said);
		await bookOnce(scope, link, request, seat()).catch(() => undefined);
		expect(await open()).toEqual([]);
	});

	it('is booked though nothing can be kept', async () => {
		memoryStorage().fail = { 'put:vault': () => new DOMException('x', 'QuotaExceededError') };
		createReservation.mockResolvedValue(answer());
		expect(await bookOnce(scope, link, request, seat())).toEqual({ state: 'booked', id: 9 });
	});
});

describe('the list of bookings', () => {
	const AT = 1_000_000;
	it('settles none of another library, or in the list of another address', () => {
		const there = { ...listed('R 42', 600), siteName: 'Scienze' };
		expect(settled([there], 1000)).toBe(false);
		// Perhaps the same library under another name: not "not booked" either.
		expect(settled([there], 120_000)).toBe(false);
		expect(settled([{ ...there, siteName: 'Centrale' }], 1000)).toBe(true);
		const sent = { what: seat(), at: AT, until: Infinity };
		const list = [listed('R 42', 600)];
		expect(isSettled(sent, list, AT + 3_600_000, 'other@example.org')).toBe(false);
		expect(isSettled(sent, list, AT + 3_600_000, 'STUDENT@example.org')).toBe(true);
	});

	const settled = (list: AffluencesMyReservation[], after: number, over = {}) =>
		isSettled({ what: seat(over), at: AT, until: Infinity }, list, AT + after);

	it('settles it with the same seat at the same time, not with another or a list of before', () => {
		const same = listed('R 42 - Posto con presa elettrica', 600);
		expect(settled([same], 1000)).toBe(true);
		expect(settled([same], 1000, { linked: false })).toBe(true);
		expect(settled([same], 0)).toBe(false);
		expect(settled([listed('R 43', 600), listed('R 42', 780)], 1000)).toBe(false);
	});

	it('settles it without the seat only two minutes later, and never one still to be confirmed', () => {
		const other = listed('R 43', 600);
		expect(settled([other], 119_000)).toBe(false);
		expect(settled([other], 120_000)).toBe(true);
		expect(settled([], 3_600_000)).toBe(false);
		expect(settled([other], 3_600_000, { linked: false })).toBe(false);
	});
});
