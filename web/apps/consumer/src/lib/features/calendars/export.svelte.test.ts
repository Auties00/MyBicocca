import { afterEach, expect, it, vi } from 'vitest';
import { saveSheet } from '#lib/ui/saveSheet.svelte.ts';
import { CalendarExport } from './export.svelte.ts';
import type { CalendarsManager } from './manager.svelte.ts';
import type { ExportedEvents } from './university.ts';

const read = vi.hoisted(() => vi.fn<() => Promise<ExportedEvents>>());
vi.mock('#lib/data/session.svelte.ts', () => ({ session: { current: undefined } }));
vi.mock('#lib/features/calendar/clock.svelte.ts', () => ({
	clock: { now: { date: '2026-10-05' } }
}));
vi.mock('#lib/ui/toast.svelte.ts', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('./university.ts', () => ({ exportedEvents: read }));

afterEach(() => vi.unstubAllGlobals());

it("lessons still loading as the account changes do not open the next one's share sheet", async () => {
	const share = vi.fn(async () => {});
	vi.stubGlobal('navigator', { share, canShare: () => true });
	const entry = { id: 'lessons', source: 'lesson', colorKey: 'indigo' };
	const career = { kind: 'career', label: 'Informatica L', entries: [entry] };
	const manager = {
		tree: { account: { careers: [career] }, calendars: [] },
		ready: async () => ({})
	};
	const calendars = new CalendarExport(manager as unknown as CalendarsManager);
	const none: ExportedEvents = { byFeed: new Map(), failedMonths: [], examsFailed: false };

	let arrive: (events: ExportedEvents) => void = () => {};
	read.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
	const late = calendars.run('share');
	await vi.waitFor(() => expect(read).toHaveBeenCalled());
	saveSheet.drop();
	arrive(none);
	expect(await late).toBe(false);
	expect(share).not.toHaveBeenCalled();
	expect(calendars.preparing).toBe(false);

	read.mockResolvedValueOnce(none);
	expect(await calendars.run('share')).toBe(true);
	expect(share).toHaveBeenCalledOnce();
});
