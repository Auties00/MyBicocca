import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CourseIndex } from '#lib/features/courseSelection/courseIndex.ts';
import { parseCourseCode } from './courseCode.ts';
import { ALL, coursesBeside, filterCourses, type EnrolledCourse } from './courses.ts';
import type { FiledList } from './filing.svelte.ts';

/** The page's window: there before the modules are, which watch it from then on. */
const view = vi.hoisted(
	() => (globalThis.window = new EventTarget() as Window & typeof globalThis)
);
const app = vi.hoisted(() => ({
	session: {} as { current: unknown },
	calendars: { settled: true, calendars: [], load: async () => undefined },
	/** The accounts whose plans were to be read again, and how often the index was asked by then. */
	invalidated: [] as [account: string, asked: number][],
	asked: [] as { account: string; answer: (index: CourseIndex) => void; fail: () => void }[]
}));

vi.mock('#lib/data/session.svelte.ts', () => ({ session: app.session }));
vi.mock('#lib/features/calendars/store.svelte.ts', () => ({
	externalCalendarsStore: () => app.calendars
}));
vi.mock('#lib/features/courseSelection/courseIndex.ts', () => ({
	courseIndexQuery: (scope: { account: { id: string } }) => ({
		key: ['acct', scope.account.id, 'index'],
		load: () =>
			new Promise((resolve, reject) => {
				app.asked.push({
					account: scope.account.id,
					answer: resolve,
					fail: () => reject(new Error('refused'))
				});
			}),
		policy: { staleMs: 0 }
	}),
	invalidatePlans: (scope: { account: { id: string } }) =>
		app.invalidated.push([scope.account.id, app.asked.length])
}));

const { cache } = await import('#lib/data/query.svelte.ts');
const { CourseFiling, INDEX_WAIT_MS } = await import('./filing.svelte.ts');

const courses = ['2223-1-E3101Q101', null, '2324-2-E3101Q105', '2526-1-F1801Q001'].map(
	(idNumber, order): EnrolledCourse => ({
		id: order + 1,
		shortName: `S${order + 1}`,
		fullName: `Course ${order + 1}`,
		displayName: `Course ${order + 1}`,
		idNumber,
		code: parseCourseCode(idNumber),
		moodleFavourite: false,
		hidden: false,
		order,
		lastAccess: null
	})
);
const filed = (code: string, courseYear: number) => ({
	code,
	courseYear,
	offerYear: 2025,
	hosts: []
});
const index = (first: number, second: number): CourseIndex => ({
	careers: [{ careerId: 1, courses: [filed('E3101Q101', first), filed('E3101Q105', second)] }],
	calendars: [],
	partial: false
});
const INDEX = index(1, 2);
const ORDER = [3, 1, 2, 4];
const CHANGED = index(3, 2);
const CHANGED_ORDER = [1, 3, 2, 4];
const MOODLE = [1, 2, 3, 4];

const signIn = (id: string) => {
	app.session.current = { account: { id, careers: [{ id: 1, status: 'active' }] } };
};

let session = $state.raw<unknown>();
Object.defineProperty(app.session, 'current', {
	get: () => session,
	set: (value) => (session = value)
});

let closing: (() => void)[] = [];
/** Runs `create` as a component's initialization would; closed after the test, or by the caller. */
function mounted<T>(create: () => T): { value: T; close: () => void } {
	let value!: T;
	const close = $effect.root(() => {
		value = create();
	});
	flushSync();
	closing.push(close);
	return { value, close };
}

const page = (list: FiledList) =>
	list.settled
		? filterCourses(courses, ALL, list.shelves(courses), () => false).groups.map(
				(group) => group.editions[0].id
			)
		: undefined;
const beside = (list: FiledList) =>
	list.settled
		? coursesBeside(courses, 1, list.shelves(courses), '').map((group) => group.editions[0].id)
		: undefined;
const settle = async (ms = 0) => {
	await vi.advanceTimersByTimeAsync(ms);
	flushSync();
};

beforeEach(async () => {
	vi.useFakeTimers();
	app.asked.length = 0;
	app.invalidated.length = 0;
	app.calendars.settled = true;
	await cache.remove(['acct']);
	signIn('a');
});
afterEach(() => {
	for (const close of closing) close();
	closing = [];
	vi.useRealTimers();
});

describe('CourseFiling', () => {
	it('asks for nothing until a list is on screen', async () => {
		const { value: filing } = mounted(() => new CourseFiling());
		await settle(INDEX_WAIT_MS);
		expect(app.asked).toHaveLength(0);
		mounted(() => filing.list(() => true));
		await settle();
		expect(app.asked).toHaveLength(1);
	});

	it('hides the courses while the index is pending, then gives their final order', async () => {
		const { value: filing } = mounted(() => new CourseFiling());
		const { value: list } = mounted(() => filing.list(() => true));
		await settle(INDEX_WAIT_MS - 1);
		expect(page(list)).toBeUndefined();
		expect(list.refreshing).toBe(true);
		app.asked[0].answer(INDEX);
		await settle();
		expect(page(list)).toEqual(ORDER);
		expect(list.refreshing).toBe(false);
	});

	it('lets the courses through at the limit, and a late answer moves nothing', async () => {
		const { value: filing } = mounted(() => new CourseFiling());
		const { value: list } = mounted(() => filing.list(() => true));
		await settle(INDEX_WAIT_MS);
		expect(page(list)).toEqual(MOODLE);
		expect(list.refreshing).toBe(false);
		app.asked[0].answer(INDEX);
		await settle();
		expect(page(list)).toEqual(MOODLE);
	});

	it('lets the courses through when the index fails, and a later answer moves nothing', async () => {
		const { value: filing } = mounted(() => new CourseFiling());
		const { value: list } = mounted(() => filing.list(() => true));
		await settle();
		app.asked[0].fail();
		await settle();
		expect(page(list)).toEqual(MOODLE);
		cache.revalidate();
		await settle();
		app.asked[1].answer(INDEX);
		await settle();
		expect(page(list)).toEqual(MOODLE);
	});

	it('takes the newest index while the list waits for something else', async () => {
		let ready = $state(false);
		const { value: filing } = mounted(() => new CourseFiling());
		const { value: list } = mounted(() => filing.list(() => ready));
		await settle(INDEX_WAIT_MS);
		app.asked[0].answer(INDEX);
		await settle();
		expect(page(list)).toBeUndefined();
		ready = true;
		expect(page(list)).toEqual(ORDER);
	});

	it('draws a saved index at once and keeps it when another comes, until the next visit', async () => {
		cache.set(['acct', 'a', 'index'], () => INDEX);
		await settle(1);
		const first = mounted(() => new CourseFiling());
		const { value: list, close } = mounted(() => {
			const created = first.value.list(() => true);
			expect(page(created)).toEqual(ORDER);
			return created;
		});
		await settle();
		app.asked[0].answer(CHANGED);
		await settle();
		expect(page(list)).toEqual(ORDER);
		expect(list.refreshing).toBe(false);
		close();
		first.close();
		const { value: filing } = mounted(() => new CourseFiling());
		expect(page(mounted(() => filing.list(() => true)).value)).toEqual(CHANGED_ORDER);
	});

	describe('under a press', () => {
		const press = () => view.dispatchEvent(new Event('pointerdown'));
		const click = async () => {
			view.dispatchEvent(new Event('click'));
			await settle();
		};
		afterEach(click);

		it.each([
			['the index', () => app.asked[0].answer(INDEX), ORDER],
			['its failure', () => app.asked[0].fail(), MOODLE]
		])('brings no courses with %s', async (_, come, order) => {
			const { value: filing } = mounted(() => new CourseFiling());
			const { value: list } = mounted(() => filing.list(() => true));
			await settle();
			press();
			come();
			await settle(100);
			expect(page(list)).toBeUndefined();
			await click();
			expect(page(list)).toEqual(order);
		});

		it('brings no courses at the limit', async () => {
			const { value: filing } = mounted(() => new CourseFiling());
			const { value: list } = mounted(() => filing.list(() => true));
			await settle(INDEX_WAIT_MS - 100);
			press();
			await settle(200);
			expect(page(list)).toBeUndefined();
			await click();
			expect(page(list)).toEqual(MOODLE);
		});

		it('files none anew by the answer to a refresh', async () => {
			const { value: filing } = mounted(() => new CourseFiling());
			const { value: list } = mounted(() => filing.list(() => true));
			await settle();
			app.asked[0].fail();
			await settle();
			void list.refresh();
			await settle();
			press();
			app.asked[1].answer(INDEX);
			await settle(100);
			expect(page(list)).toEqual(MOODLE);
			await click();
			expect(page(list)).toEqual(ORDER);
		});
	});

	it('files the courses by the answer to a refresh, and says so until it comes', async () => {
		const { value: filing } = mounted(() => new CourseFiling());
		const { value: list } = mounted(() => filing.list(() => true));
		await settle(INDEX_WAIT_MS);
		app.asked[0].fail();
		await settle();
		const refreshed = list.refresh();
		expect(app.invalidated).toEqual([['a', 1]]);
		await settle(INDEX_WAIT_MS);
		expect(list.refreshing).toBe(true);
		expect(page(list)).toEqual(MOODLE);
		app.asked[1].answer(INDEX);
		await refreshed;
		await settle();
		expect(list.refreshing).toBe(false);
		expect(page(list)).toEqual(ORDER);
	});

	it('gives the pane beside a course the order of the page, whatever came meanwhile', async () => {
		const { value: filing } = mounted(() => new CourseFiling());
		const onPage = mounted(() => filing.list(() => true));
		await settle(INDEX_WAIT_MS);
		expect(page(onPage.value)).toEqual(MOODLE);
		app.asked[0].answer(INDEX);
		await settle();
		onPage.close();
		const pane = mounted(() => filing.list(() => true));
		await settle();
		expect(beside(pane.value)).toEqual(MOODLE);
		await Promise.all([pane.value.refresh(), settle().then(() => app.asked.at(-1)!.answer(INDEX))]);
		await settle();
		expect(beside(pane.value)).toEqual(ORDER);
		expect(page(mounted(() => filing.list(() => true)).value)).toEqual(ORDER);
	});

	it('leaves a refresh that ends beside a course for the next visit', async () => {
		const { value: filing, close } = mounted(() => new CourseFiling());
		const onPage = mounted(() => filing.list(() => true));
		await settle(INDEX_WAIT_MS);
		app.asked[0].fail();
		await settle();
		const refreshed = onPage.value.refresh();
		await settle(2_000);
		onPage.close();
		const pane = mounted(() => filing.list(() => true));
		expect(beside(pane.value)).toEqual(MOODLE);
		expect(pane.value.refreshing).toBe(false);
		app.asked[1].answer(INDEX);
		await refreshed;
		await settle();
		expect(beside(pane.value)).toEqual(MOODLE);
		pane.close();
		close();
		const { value: next } = mounted(() => new CourseFiling());
		expect(page(mounted(() => next.list(() => true)).value)).toEqual(ORDER);
	});

	it('keeps the courses on screen after a refresh with nothing to read', async () => {
		app.calendars.settled = false;
		const { value: filing } = mounted(() => new CourseFiling());
		const { value: list } = mounted(() => filing.list(() => true));
		await settle(INDEX_WAIT_MS);
		expect(page(list)).toEqual(MOODLE);
		await list.refresh();
		await settle();
		expect(page(list)).toEqual(MOODLE);
	});

	it("moves nothing in another account when the last one's refresh ends", async () => {
		const { value: filing } = mounted(() => new CourseFiling());
		const { value: list } = mounted(() => filing.list(() => true));
		await settle();
		app.asked[0].answer(INDEX);
		await settle();
		const refreshed = list.refresh();
		await settle();
		signIn('b');
		await settle(INDEX_WAIT_MS);
		expect(page(list)).toEqual(MOODLE);
		app.asked.at(-1)!.answer(INDEX);
		await settle();
		app.asked[1].answer(CHANGED);
		await refreshed;
		await settle();
		expect(page(list)).toEqual(MOODLE);
	});

	it("waits anew for another account, never with the last one's index", async () => {
		const { value: filing } = mounted(() => new CourseFiling());
		const { value: list } = mounted(() => filing.list(() => true));
		await settle();
		app.asked[0].answer(INDEX);
		await settle();
		expect(page(list)).toEqual(ORDER);
		signIn('b');
		await settle();
		expect(page(list)).toBeUndefined();
		expect(app.asked.at(-1)!.account).toBe('b');
		app.asked.at(-1)!.answer(CHANGED);
		await settle();
		expect(page(list)).toEqual(CHANGED_ORDER);
	});
});
