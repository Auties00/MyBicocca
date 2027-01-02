import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { UnclearWrite } from '#lib/data/unclear.ts';
import { m } from '#lib/paraglide/messages.js';
import { stubPage } from '#lib/testing/page.ts';
import { outcomes } from '../outcomes.svelte.ts';

const dialog = vi.hoisted(() => ({
	props: {} as { open: boolean; onconfirm: () => Promise<void>; onclosed?: () => void }
}));
const cancelBooking = vi.hoisted(() => vi.fn());
const isGone = vi.hoisted(() => vi.fn());
const read = vi.hoisted(() => ({ list: {} as object }));
const scope = vi.hoisted(() => ({
	account: { id: 'a', displayName: 'Mario Rossi' },
	career: { id: 1, studentNumber: '1' },
	api: { esse3: { examsCalendar: { getBookingStatino: () => undefined } } }
}));
vi.mock('$app/navigation', () => ({ goto: async () => {} }));
vi.mock('$app/state', () => ({ page: { state: {}, url: new URL('https://app.test/') } }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('#lib/ui/ConfirmDialog.svelte', () => ({
	default: (_: unknown, props: typeof dialog.props) => ((dialog.props = props), {})
}));
vi.mock('#lib/data/clock.svelte.ts', () => ({ now: { current: new Date(2027, 0, 10) } }));
vi.mock('#lib/data/network.svelte.ts', () => ({
	network: { online: true },
	whenBack: () => () => undefined
}));
vi.mock('#lib/features/careers/scope.svelte.ts', () => ({ flowScope: () => () => scope }));
vi.mock('#lib/data/query.svelte.ts', () => ({
	query: (options: () => unknown) => (options() === 'bookings' ? read.list : { data: undefined })
}));
vi.mock('../queries.ts', () => ({
	bookingsQuery: () => 'bookings',
	enrolledCountQuery: () => 'count'
}));
vi.mock('../writes.ts', () => ({ cancelBooking, isGone, writeFailure: () => '' }));
const openPdf = vi.hoisted(() => vi.fn());
vi.mock('#lib/ui/files.ts', () => ({ openPdf, saveCalendarEvent: () => undefined }));
vi.mock('./Ticket.svelte', () => ({ default: () => ({}) }));

const slug = '1-2-3';
const booking = {
	slug,
	key: { courseOfStudyId: 1, activityId: 2, callId: 3 },
	studentId: 5,
	title: 'Reti',
	callDescription: null,
	kind: 'written',
	callType: 'final',
	room: null,
	building: null,
	credits: null,
	position: null,
	bookedAt: null,
	note: null,
	at: new Date(2027, 0, 20),
	timed: true,
	cancellableUntil: new Date(2027, 0, 15)
};
vi.mock('../model.ts', async (original) => ({
	...(await original<typeof import('../model.ts')>()),
	toBooking: (row: unknown) => row,
	canCancel: () => true
}));

let page: Document;
let shown: object;
let open = $state.raw({ slug });
let list = $state.raw<{ data: object[]; askedAt: number; error?: object }>({
	data: [booking],
	askedAt: 1
});
let next: Partial<typeof list> = {};
const refresh = vi.fn(async () => {
	list = { ...list, ...next };
});

beforeEach(async () => {
	const dom = stubPage();
	const query = { matches: false, addEventListener() {}, removeEventListener() {} };
	const screen = { width: 1280, height: 800, addEventListener() {} };
	Object.assign(dom, { screen, innerWidth: 1280, innerHeight: 800, matchMedia: () => query });
	page = dom.document as unknown as Document;
	outcomes.clearDoubt(scope as never, slug);
	list = { data: [booking], askedAt: 1 };
	refresh.mockClear();
	cancelBooking.mockReset().mockRejectedValue(new UnclearWrite({ kind: 'timeout' }));
	isGone.mockReset().mockResolvedValue(false);
	read.list = {
		get data() {
			return list.data;
		},
		get askedAt() {
			return list.askedAt;
		},
		get error() {
			return list.error;
		},
		status: 'success',
		refresh
	};
	const { default: BookingPage } = await import('./BookingPage.svelte');
	open = { slug };
	shown = mount(BookingPage, {
		target: page.body,
		props: {
			get slug() {
				return open.slug;
			}
		}
	});
	flushSync();
}, 60_000);
afterEach(async () => {
	await unmount(shown);
	vi.unstubAllGlobals();
});

const settled = async () => {
	await new Promise((resolve) => setTimeout(resolve, 20));
	flushSync();
};
async function press() {
	const button = [...page.querySelectorAll('button')].find(({ textContent }) =>
		textContent.includes(m.exams_cancel_action())
	);
	button!.click();
	await settled();
}
const said = () => page.body.textContent.includes(m.exams_unclear());
const later = () => Date.now() + 1_000;

async function lost() {
	await press();
	expect(dialog.props.open).toBe(true);
	expect(refresh).not.toHaveBeenCalled();
	await dialog.props.onconfirm();
	dialog.props.open = false;
	await settled();
	expect(said()).toBe(true);
}

it('a cancelling without an answer is said on the page, and offered again only once Esse3 still shows it', async () => {
	await lost();
	next = { error: { kind: 'offline' } };
	await press();
	expect(refresh).toHaveBeenCalledOnce();
	expect(dialog.props.open).toBe(false);
	expect(said()).toBe(true);

	next = { error: undefined, askedAt: later() };
	await press();
	expect(dialog.props.open).toBe(true);
	expect(said()).toBe(false);
	expect(cancelBooking).toHaveBeenCalledOnce();
});

it('a list on its way since before the answer was lost does not count: Esse3 is asked once more', async () => {
	await lost();
	next = { askedAt: Date.now() - 1_000 };
	await press();
	expect(refresh).toHaveBeenCalledTimes(2);
	expect(dialog.props.open).toBe(false);
	expect(said()).toBe(true);
});

it('closed, it is asked of Esse3 all the same before the next', async () => {
	await lost();
	page.querySelector<HTMLElement>('[role=alert] button')!.click();
	await settled();
	expect(said()).toBe(false);
	next = { error: { kind: 'offline' } };
	await press();
	expect(dialog.props.open).toBe(false);
	expect(said()).toBe(true);
});

it('gone from the bookings read since: it was cancelled', async () => {
	await lost();
	isGone.mockResolvedValue(true);
	next = { error: undefined, data: [], askedAt: later() };
	await press();
	await settled();
	expect(page.body.textContent).toContain(m.exams_cancelled_title());
	expect(said()).toBe(false);
});

it('gone, and Esse3 does not tell why: still said that nobody knows', async () => {
	await lost();
	next = { error: undefined, data: [], askedAt: later() };
	await press();
	expect(isGone).toHaveBeenCalledWith(scope, booking.key, []);
	expect(page.body.textContent).not.toContain(m.exams_cancelled_title());
	expect(said()).toBe(true);
});

const receipt = () =>
	[...page.querySelectorAll('button')]
		.find(({ textContent }) => textContent.includes(m.exams_receipt()))!
		.click();
const failed = () => page.body.textContent.includes(m.exams_receipt_failed());

it("does not say of the next booking that the last one's receipt failed", async () => {
	list = { ...list, data: [booking, { ...booking, slug: '4-5-6', title: 'Basi di dati' }] };
	const { DataFailure } = await import('#lib/data/errors.ts');
	openPdf
		.mockReset()
		.mockRejectedValueOnce(new DataFailure({ kind: 'not_found', service: 'esse3' }));
	receipt();
	await settled();
	expect(failed()).toBe(true);
	open = { slug: '4-5-6' };
	await settled();
	expect(page.body.textContent).toContain('Basi di dati');
	expect(failed()).toBe(false);
});

it('does not say so either where the answer comes after the step to the next', async () => {
	list = { ...list, data: [booking, { ...booking, slug: '4-5-6', title: 'Basi di dati' }] };
	const { DataFailure } = await import('#lib/data/errors.ts');
	let fail: (reason: Error) => void = () => {};
	openPdf.mockReset().mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
	receipt();
	await settled();
	open = { slug: '4-5-6' };
	await settled();
	fail(new DataFailure({ kind: 'not_found', service: 'esse3' }));
	await settled();
	expect(failed()).toBe(false);
});
