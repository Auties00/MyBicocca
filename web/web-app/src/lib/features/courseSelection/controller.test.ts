import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { CourseSelectionController } from './controller.svelte.ts';
import { sameSelection } from './manage.ts';
import type { SplitOption } from './partitions.ts';
import type { CatalogCourse, OfferedSplit } from './queries.ts';

/** The narrowed splits the test hands out, by `adCod`, each when the test says so. */
const offers = vi.hoisted(() => ({
	asked: [] as string[],
	settle: new Map<string, (offer: unknown) => void>(),
	catalog: [] as unknown[]
}));

vi.mock('./queries.ts', () => ({
	fetchQuery: (options: { load: () => Promise<unknown> }) => options.load(),
	planCoursesQuery: () => ({ key: ['plan'], load: async () => offers.catalog }),
	courseCatalogQuery: (scope: { career: { id: number } }) => ({
		key: ['catalog', scope.career.id],
		load: async () => ({ currentYear: 2026, courses: offers.catalog })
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

const scope = { account: { id: 'a' }, career: { id: 1 } } as SessionScope;

function answer(code: string, offer: OfferedSplit): Promise<void> {
	offers.settle.get(code)?.(offer);
	return new Promise((resolve) => setTimeout(resolve));
}

beforeEach(() => {
	offers.asked = [];
	offers.settle.clear();
});

describe('CourseSelectionController', () => {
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
