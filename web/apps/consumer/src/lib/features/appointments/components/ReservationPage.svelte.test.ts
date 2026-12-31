import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DataFailure } from '#lib/data/errors.ts';
import { m } from '#lib/paraglide/messages.js';
import { stubPage } from '#lib/testing/page.ts';

const openPdf = vi.hoisted(() => vi.fn());
const blank = vi.hoisted(() => () => ({ default: () => ({}) }));
const reservations = vi.hoisted(() =>
	['A1', 'B2'].map((code, index) => ({
		code,
		entryId: index + 1,
		serviceName: `Sportello ${code}`,
		serviceGroup: null,
		start: new Date(2027, 0, 20, 10),
		end: new Date(2027, 0, 20, 11),
		webConferenceUrl: null
	}))
);
vi.mock('$app/navigation', () => ({ goto: async () => {}, afterNavigate: () => {} }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('$app/state', () => ({ page: { state: {}, url: new URL('https://app.test/') } }));
vi.mock('#lib/data/clock.svelte.ts', () => ({
	Clock: class {
		now = new Date(2027, 0, 10);
	}
}));
vi.mock('#lib/data/network.svelte.ts', () => ({
	network: { online: true },
	whenBack: () => () => undefined
}));
vi.mock('#lib/data/session.svelte.ts', () => ({
	session: { current: { account: { id: 'a' }, api: {} } }
}));
vi.mock('#lib/ui/files.ts', () => ({ openPdf, saveCalendarEvent: () => undefined }));
vi.mock('#lib/ui/ConfirmDialog.svelte', blank);
vi.mock('#lib/features/services/components/BookingPane.svelte', blank);
vi.mock('../booking.ts', () => ({ cancelAppointment: async () => {} }));
vi.mock('../reservations.ts', () => ({ forgetReservation: async () => {} }));
vi.mock('../outcomes.svelte.ts', () => ({
	outcomes: { booked: () => undefined, cancelled: () => undefined, settle: () => undefined }
}));
vi.mock('../useReservations.svelte.ts', () => ({
	useReservations: () => ({ data: reservations, refresh: async () => {} })
}));
vi.mock('./Pass.svelte', blank);
vi.mock('./QrViewer.svelte', blank);

let page: Document;
let shown: object;
let open = $state.raw('A1');

beforeEach(async () => {
	const dom = stubPage();
	const query = { matches: false, addEventListener() {}, removeEventListener() {} };
	const screen = { width: 1280, height: 800, addEventListener() {} };
	Object.assign(dom, { screen, innerWidth: 1280, innerHeight: 800, matchMedia: () => query });
	page = dom.document as unknown as Document;
	openPdf.mockReset();
	open = 'A1';
	const { default: ReservationPage } = await import('./ReservationPage.svelte');
	shown = mount(ReservationPage, {
		target: page.body,
		props: {
			get code() {
				return open;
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
const failed = () => page.body.textContent.includes(m.appointments_pdf_failed());
const ask = () =>
	[...page.querySelectorAll('button')]
		.find(({ textContent }) => textContent.includes(m.appointments_pdf()))!
		.click();

it('does not say of the next appointment that the last one’s file failed', async () => {
	openPdf.mockRejectedValueOnce(new DataFailure({ kind: 'not_found', service: 'planning' }));
	ask();
	await settled();
	expect(failed()).toBe(true);
	open = 'B2';
	await settled();
	expect(page.body.textContent).toContain('Sportello B2');
	expect(failed()).toBe(false);
});

it('nor where the answer comes after the step to the next', async () => {
	let fail: (reason: Error) => void = () => {};
	openPdf.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
	ask();
	await settled();
	open = 'B2';
	await settled();
	fail(new DataFailure({ kind: 'not_found', service: 'planning' }));
	await settled();
	expect(failed()).toBe(false);
});
