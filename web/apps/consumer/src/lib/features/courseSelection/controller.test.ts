import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CareerScope } from '#lib/data/session.svelte.ts';
import { CourseSelectionController } from './controller.svelte.ts';
import { sameSelection } from './manage.ts';
import type { SplitOption } from './partitions.ts';
import type { CatalogCourse, OfferedSplit } from './queries.ts';

/** The narrowed splits the test hands out, by `adCod`, each when the test says so. */
const offers = vi.hoisted(() => ({
	asked: [] as string[],
	settle: new Map<string, (offer: unknown) => void>(),
	catalog: [] as unknown[],
	/** The years read, in the order they were asked for. */
	years: [] as number[],
	/** The years whose next read fails. */
	failing: new Set<number>()
}));

vi.mock('./queries.ts', () => ({
	fetchQuery: (options: { load: () => Promise<unknown> }) => options.load(),
	planCoursesQuery: () => ({ key: ['plan'], load: async () => offers.catalog }),
	courseCatalogQuery: (scope: { career: { id: number } }) => ({
		key: ['catalog', scope.career.id],
		load: async () => ({ currentYear: 2026, courses: offers.catalog })
	}),
	courseOutlineQuery: (scope: { career: { id: number } }) => ({
		key: ['outline', scope.career.id],
		load: async () => ({ currentYear: 2026, courses: offers.catalog })
	}),
	courseYearQuery: (_scope: unknown, courseYear: number) => ({
		key: ['year', courseYear],
		load: async () => {
			offers.years.push(courseYear);
			if (offers.failing.delete(courseYear)) throw new Error('Esse3 is down');
			return (offers.catalog as CatalogCourse[]).filter((item) => item.courseYear === courseYear);
		}
	}),
	offeredSplitQuery: (_scope: unknown, course: { code: string }) => ({
		key: ['offered', course.code],
		load: () => {
			offers.asked.push(course.code);
			return new Promise((resolve) => offers.settle.set(course.code, resolve));
		}
	}),
	addedCourseQuery: () => ({ key: ['added'], load: () => Promise.reject(new Error('unused')) }),
	loadCourseSpaces: async () => [],
	subscribe: async () => false
}));

const option = (code: string): SplitOption => ({ code, description: null, factor: 'CLA' });
const STREAMS = ['T1', 'T2', 'T1GLA', 'T1GLB'].map(option);

const course = (code: string, overrides: Partial<CatalogCourse> = {}): CatalogCourse => ({
	code,
	name: code,
	courseYear: 1,
	offerYear: 2026,
	programCode: 'E3101Q',
	status: 'planned',
	grade: null,
	cumLaude: false,
	rowId: null,
	hasLessons: true,
	semester: 1,
	splitYear: 2026,
	options: STREAMS,
	known: {},
	selectedByDefault: true,
	unfiltered: true,
	...overrides
});

const scope = { account: { id: 'a' }, career: { id: 1 } } as CareerScope;

function answer(code: string, offer: OfferedSplit): Promise<void> {
	offers.settle.get(code)?.(offer);
	return new Promise((resolve) => setTimeout(resolve));
}

beforeEach(() => {
	offers.asked = [];
	offers.settle.clear();
	offers.years = [];
	offers.failing.clear();
});

describe('CourseSelectionController', () => {
	it('loads a year at a time, the one on screen first, each shown with its splits', async () => {
		const single = { options: [option('N0')], unfiltered: false };
		offers.catalog = [
			course('FIRST'),
			course('SECOND', { courseYear: 2, ...single }),
			course('THIRD', { courseYear: 3, ...single })
		];
		const controller = new CourseSelectionController();
		const loading = controller.loadYears(scope, () => 2);
		await new Promise((resolve) => setTimeout(resolve));

		// Every year is known from the plan; the one on screen is read first.
		expect(controller.planGroups.map((group) => group.courseYear)).toEqual([1, 2, 3]);
		expect(offers.years).toEqual([2, 1]);
		expect(controller.yearReady(2)).toBe(true);
		expect(controller.isChecked('SECOND')).toBe(true);

		// The first year waits for its splits before it is shown, and the third waits its turn.
		expect(controller.yearReady(1)).toBe(false);
		expect(controller.yearLoading(1)).toBe(true);
		expect(controller.yearLoading(3)).toBe(true);
		await answer('FIRST', { options: [option('T1')], known: {} });
		await loading;

		expect(offers.years).toEqual([2, 1, 3]);
		expect([1, 2, 3].every((year) => controller.yearReady(year))).toBe(true);
		expect(controller.selection.map((saved) => saved.adCod).sort()).toEqual([
			'FIRST',
			'SECOND',
			'THIRD'
		]);
	});

	it('offers only the courses still to take, without the years left empty', async () => {
		const single = { options: [option('N0')], unfiltered: false };
		const passed = { status: 'passed' as const, selectedByDefault: false, ...single };
		offers.catalog = [
			course('OLD', passed),
			course('DONE', { courseYear: 2, ...passed }),
			course('TODO', { courseYear: 2, ...single })
		];
		const controller = new CourseSelectionController();
		await controller.loadYears(scope, () => undefined, { withoutPassed: true });

		expect(controller.planGroups.map((group) => group.courseYear)).toEqual([2]);
		expect(offers.years).toEqual([2]);
		expect(controller.courses.map((item) => item.code)).toEqual(['TODO']);
	});

	it('takes back a selection kept over a reload, in the years it was read in', async () => {
		const single = { options: [option('N0')], unfiltered: false };
		offers.catalog = [
			course('KEPT_OFF', single),
			course('PICKED', { selectedByDefault: false, unfiltered: false }),
			course('UNREAD', { courseYear: 2, ...single })
		];
		const added = { name: 'Other', offerYear: 2026, programCode: 'P', programName: 'Other' };
		const controller = new CourseSelectionController();
		controller.restore(
			[
				{ adCod: 'PICKED', stream: 'T2' },
				{ adCod: 'OTHER', added }
			],
			[1]
		);
		// Before anything is read, the kept selection stands for it.
		expect(controller.selection.map((saved) => saved.adCod)).toEqual(['PICKED', 'OTHER']);

		await controller.loadYears(scope, () => undefined);
		expect(controller.isChecked('KEPT_OFF')).toBe(false);
		expect(controller.isChecked('PICKED')).toBe(true);
		expect(controller.selection.find((saved) => saved.adCod === 'PICKED')).toEqual({
			adCod: 'PICKED',
			stream: 'T2'
		});
		// A year not read before the reload starts from the defaults.
		expect(controller.isChecked('UNREAD')).toBe(true);
		// The course of another programme is listed again, checked.
		expect(controller.courses.some((item) => item.code === 'OTHER')).toBe(true);
		expect(controller.selection.map((saved) => saved.adCod).sort()).toEqual([
			'OTHER',
			'PICKED',
			'UNREAD'
		]);
	});

	it('retries a year that failed by itself, the others kept', async () => {
		const single = { options: [option('N0')], unfiltered: false };
		offers.catalog = [course('FIRST', single), course('SECOND', { courseYear: 2, ...single })];
		offers.failing.add(2);
		const controller = new CourseSelectionController();
		await controller.loadYears(scope, () => undefined);

		expect(controller.yearReady(1)).toBe(true);
		expect(controller.yearError(2)).toBeDefined();
		expect(controller.yearLoading(2)).toBe(false);

		controller.toggle('FIRST', false);
		await controller.retryYear(2);
		expect(controller.yearReady(2)).toBe(true);
		expect(controller.yearError(2)).toBeUndefined();
		expect(controller.isChecked('FIRST')).toBe(false);
		expect(offers.years).toEqual([1, 2, 2]);
	});

	it('lists the courses before the timetables say which partitions have lessons', async () => {
		offers.catalog = [
			course('TODO'),
			course('DONE', { status: 'passed', selectedByDefault: false }),
			course('PLAIN', { options: [option('N0')], unfiltered: false })
		];
		const controller = new CourseSelectionController();
		await controller.load(scope);

		expect(controller.ready).toBe(true);
		expect(controller.selection.map(({ adCod }) => adCod)).toEqual(['TODO', 'PLAIN']);
		/* Only the course still to pass is narrowed at once; its row waits, the others don't. */
		expect(offers.asked).toEqual(['TODO']);
		const [todo, done, plain] = controller.courses;
		expect(controller.control(todo).kind).toBe('loading');
		expect(controller.control(done).kind).toBe('choice');
		expect(controller.control(plain).kind).toBe('single');
	});

	it('narrows a split to the partitions with lessons and reads the known split among them', async () => {
		offers.catalog = [course('TODO', { known: { stream: 'T1', labGroup: 'T1GLA' } })];
		const controller = new CourseSelectionController();
		await controller.load(scope);
		expect(controller.selection).toEqual([{ adCod: 'TODO', stream: 'T1', labGroup: 'T1GLA' }]);

		await answer('TODO', { options: ['T1', 'T2'].map(option), known: { stream: 'T1' } });
		const [todo] = controller.courses;
		expect(todo.unfiltered).toBe(false);
		expect(todo.options.map(({ code }) => code)).toEqual(['T1', 'T2']);
		expect(controller.control(todo).kind).toBe('choice');
		expect(controller.selection).toEqual([{ adCod: 'TODO', stream: 'T1' }]);
		/* What the timetables narrowed is no change of the student's. */
		expect(sameSelection(controller.initial, controller.selection)).toBe(true);
	});

	it('keeps a saved split, and what the student chose while the timetable loaded', async () => {
		offers.catalog = [course('SAVED'), course('TODO')];
		const controller = new CourseSelectionController();
		await controller.load(scope, [{ adCod: 'SAVED', stream: 'T2' }]);
		expect(offers.asked).toEqual(['SAVED', 'TODO']);

		controller.toggle('TODO', true);
		controller.choose(controller.courses[1], 'stream', 'T2');
		await answer('SAVED', { options: ['T1', 'T2'].map(option), known: {} });
		await answer('TODO', { options: ['T1', 'T2'].map(option), known: { stream: 'T1' } });

		expect(controller.selection).toEqual([
			{ adCod: 'SAVED', stream: 'T2' },
			{ adCod: 'TODO', stream: 'T2' }
		]);
		expect(controller.initial).toEqual([{ adCod: 'SAVED', stream: 'T2' }]);
	});

	it('narrows a passed course when the student checks it, once', async () => {
		offers.catalog = [course('DONE', { status: 'passed', selectedByDefault: false })];
		const controller = new CourseSelectionController();
		await controller.load(scope);
		expect(offers.asked).toEqual([]);

		controller.toggle('DONE', true);
		controller.toggle('DONE', false);
		controller.toggle('DONE', true);
		void controller.narrow(controller.courses[0]);
		expect(offers.asked).toEqual(['DONE']);
		expect(controller.control(controller.courses[0]).kind).toBe('loading');

		await answer('DONE', { options: [option('T1')], known: {} });
		expect(controller.control(controller.courses[0]).kind).toBe('single');
		void controller.narrow(controller.courses[0]);
		expect(offers.asked).toEqual(['DONE']);
	});
});
