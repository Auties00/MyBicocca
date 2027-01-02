/* What the pages say of exam bookings that got no answer (live.svelte.ts), over what the browser keeps. */
import { Esse3Error } from '@mybicocca/data-api/esse3';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CareerScope } from '#lib/data/session.svelte.ts';
import { UnclearWrite } from '#lib/data/unclear.ts';
import { forgetSent } from '#lib/data/sendOnce.ts';
import { memoryLocks, resetMemoryStorage } from '#lib/testing/memoryStorage.ts';
import { unclearBookings } from './live.svelte.ts';
import type { ExamCall } from './model.ts';
import { bookCall } from './writes.ts';

vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	...(await import('#lib/testing/memoryStorage.ts')).memoryIdb()
}));
/** Settles once no press is under way: at once, unless a test holds one. */
const pressOver = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('#lib/ui/steady.svelte.ts', async (original) => ({
	...(await original<typeof import('#lib/ui/steady.svelte.ts')>()),
	pressOver
}));

const key = { courseOfStudyId: 1, activityId: 2, callId: 3 };
const call = {
	key,
	activityChoiceId: 4,
	title: 'Reti',
	date: new Date(Date.now() + 86_400_000),
	timed: true
} as ExamCall;

let post: ReturnType<typeof vi.fn>;
let scope: CareerScope;
let close: () => void;

beforeEach(() => {
	resetMemoryStorage();
	Object.defineProperty(navigator, 'locks', { value: memoryLocks(), configurable: true });
	post = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
	scope = {
		account: { id: 'a' },
		career: { id: 1, enrollmentTraitId: 1 },
		api: {
			esse3: {
				examsCalendar: { postExamCallEnrolledList: post },
				transcript: { getBookingsByMatId: async () => [] }
			}
		}
	} as unknown as CareerScope;
});
afterEach(() => close());

type List = { data: Array<typeof key> | undefined; updatedAt: number | undefined };

/** What comes next is in another tab, or on the page loaded anew: it knows nothing but what is kept. */
const elsewhere = () => forgetSent('a');

function page() {
	elsewhere();
	let list = $state.raw<List>({ data: undefined, updatedAt: undefined });
	let unclear!: ReturnType<typeof unclearBookings>;
	const stop = $effect.root(() => {
		const read = {
			get data() {
				return list.data;
			},
			get updatedAt() {
				return list.updatedAt;
			}
		};
		unclear = unclearBookings(
			() => scope,
			read as unknown as Parameters<typeof unclearBookings>[1]
		);
	});
	close = stop;
	flushSync();
	return {
		unclear,
		/** Books as the call's page does. */
		book: (what = call) => bookCall(scope, what, '', unclear.told).catch((error: unknown) => error),
		loaded: (data: List['data'], updatedAt = Date.now() + 1) => {
			list = { data, updatedAt };
			flushSync();
		},
		titles: () => unclear.sent.map(({ what }) => what.title)
	};
}

describe('an exam booking that got no answer', () => {
	it('is told of after a reload, with its exam, and no other goes out until that is closed', async () => {
		const first = page();
		const error = await first.book();
		expect(error).toBeInstanceOf(UnclearWrite);
		expect(await first.unclear.tell(error)).toBe(true);
		expect(first.titles()).toEqual(['Reti']);

		const next = page();
		await vi.waitFor(() => expect(next.titles()).toEqual(['Reti']));
		expect(next.unclear.sent[0].what.date).toEqual(call.date);
		await next.book();
		expect(post).toHaveBeenCalledOnce();

		next.unclear.close(next.unclear.sent[0]);
		expect(next.titles()).toEqual([]);
		await next.book();
		expect(post).toHaveBeenCalledTimes(2);
	});

	it('is told of only once no press is under way', async () => {
		await page().book();
		let lift!: () => void;
		pressOver.mockClear();
		pressOver.mockReturnValueOnce(new Promise<void>((resolve) => (lift = resolve)));
		const next = page();
		await vi.waitFor(() => expect(pressOver).toHaveBeenCalled());
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(next.titles()).toEqual([]);
		lift();
		await vi.waitFor(() => expect(next.titles()).toEqual(['Reti']));
	});

	it('is told of to a page open before it was sent from another tab, instead of sending', async () => {
		const other = page();
		const here = page();
		await other.book();
		elsewhere();
		const refused = await here.book({ ...call, title: 'Algoritmi', key: { ...key, callId: 9 } });
		expect(refused).not.toBeInstanceOf(UnclearWrite);
		expect(await here.unclear.tell(refused)).toBe(true);
		expect(here.titles()).toEqual(['Reti']);
		expect(post).toHaveBeenCalledOnce();
	});

	it('closed while still under way in another tab: told of again once it got no answer', async () => {
		let fail!: (error: Error) => void;
		post.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
		const other = page();
		const here = page();
		const sent = other.book();
		await vi.waitFor(() => expect(post).toHaveBeenCalledOnce());
		elsewhere();
		await here.unclear.tell(await here.book());
		here.unclear.close(here.unclear.sent[0]);
		fail(new TypeError('Failed to fetch'));
		await sent;
		await here.unclear.tell(await here.book());
		expect(here.titles()).toEqual(['Reti']);
		expect(post).toHaveBeenCalledOnce();
	}, 20_000);

	it('is over once the bookings read since show it, and only then', async () => {
		const { book, unclear, loaded, titles } = page();
		await unclear.tell(await book());
		loaded([]);
		loaded([{ ...key, callId: 9 }]);
		loaded([key], 1);
		expect(titles()).toEqual(['Reti']);
		loaded([key]);
		expect(titles()).toEqual([]);
		// Taken out of what is kept.
		await new Promise((resolve) => setTimeout(resolve, 100));
		const next = page();
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(next.titles()).toEqual([]);
	});

	it('is not told of where Esse3 refused it', async () => {
		const no = 'Appello chiuso.';
		post.mockRejectedValue(new Esse3Error(new ApiFailure(422, undefined, no, no)));
		const { book } = page();
		expect(await book()).not.toBeInstanceOf(UnclearWrite);
		const next = page();
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(next.titles()).toEqual([]);
	});
});
