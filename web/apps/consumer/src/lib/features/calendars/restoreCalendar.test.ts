import { expect, it } from 'vitest';
import { entryId, externalCalendarId } from './model.ts';
import { alive, ExternalCalendarRecords, type RecordsView } from './records.ts';

/** An account's calendars, kept in a map in place of IndexedDB. */
async function records() {
	const kept = new Map<string, unknown>();
	let view!: RecordsView;
	class Records extends ExternalCalendarRecords {
		protected changed(now: RecordsView) {
			view = now;
		}
	}
	const store = new Records('a', {
		persistence: {
			read: async (key: string) => kept.get(key),
			write: async (key: string, value: unknown) => void kept.set(key, value),
			remove: async () => undefined,
			entries: async (prefix: string) => [...kept].filter(([key]) => key.startsWith(prefix))
		} as never,
		lock: (_name: string, run: () => Promise<unknown>) => run(),
		bus: { post: () => undefined, listen: () => () => undefined } as never,
		now: () => 0,
		volatile: async () => false,
		persistStorage: async () => undefined
	} as never);
	return {
		store,
		names: () =>
			view.calendars
				.filter(alive)
				.sort((a, b) => a.sortOrder - b.sortOrder)
				.map(({ name }) => name),
		views: () => view.views
	};
}

const definition = (name: string) => ({
	name,
	academicYear: 2026,
	programCode: 'E3101Q',
	include: { lessons: true, exams: true },
	courses: []
});

it('Undo brings a deleted calendar back in its place, in its colour and as visible as it was', async () => {
	const { store, names, views } = await records();
	const [first] = [
		await store.createCalendar('programme' as never, definition('Primo') as never),
		await store.createCalendar('programme' as never, definition('Secondo') as never)
	];
	await store.updateViews([entryId(externalCalendarId(first.id), 'exam')], { visible: false });
	const before = views().map(({ id, visible, colorKey }) => ({ id, visible, colorKey }));

	const gone = await store.deleteCalendar(first.id);
	expect(names()).toEqual(['Secondo']);
	expect(views()).toHaveLength(before.length - gone.length);
	expect(gone.length).toBeGreaterThan(1);

	await store.restoreCalendar(first.id, gone);
	expect(names()).toEqual(['Primo', 'Secondo']);
	const now = views().map(({ id, visible, colorKey }) => ({ id, visible, colorKey }));
	expect(now).toHaveLength(before.length);
	expect(now).toEqual(expect.arrayContaining(before));

	// A second press, or one after it was added anew, changes nothing.
	await store.restoreCalendar(first.id, gone);
	expect(names()).toEqual(['Primo', 'Secondo']);
});
