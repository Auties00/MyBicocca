import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CareerScope } from '#lib/data/session.svelte.ts';
import { ElearningCoursesController } from './controller.svelte.ts';
import type { PlanCourse, SavedCourse } from './model.ts';
import type { SpaceRole } from './moodle.ts';
import {
	loadCourseSpaces,
	subscribe,
	type CatalogCourse,
	type CourseSpaces,
	type SpaceEntry
} from './queries.ts';

vi.mock('./queries.ts', () => ({ loadCourseSpaces: vi.fn(), subscribe: vi.fn() }));

const scope = {} as CareerScope;

const space = (
	id: number,
	role: SpaceRole,
	own: boolean,
	state: SpaceEntry['state']
): SpaceEntry => ({
	course: { id, shortName: `space-${id}`, name: `Space ${id}`, selfEnrolment: state !== 'closed' },
	role,
	suffix: null,
	own,
	state,
	instanceId: state === 'open' ? id * 10 : null
});

const course = (code: string, spaces: SpaceEntry[]): CourseSpaces => ({
	course: { code, name: code } as PlanCourse,
	year: 2026,
	spaces
});

async function loaded(courses: CourseSpaces[]): Promise<ElearningCoursesController> {
	vi.mocked(loadCourseSpaces).mockResolvedValue(courses);
	const controller = new ElearningCoursesController();
	await controller.load([{ scope, selection: [] }]);
	return controller;
}

beforeEach(() => {
	vi.mocked(subscribe).mockReset();
});

describe('ElearningCoursesController', () => {
	it('groups the spaces by course, the ones to follow first, and counts what is missing', async () => {
		const controller = await loaded([
			course('A', [
				space(1, 'base', true, 'enrolled'),
				space(2, 'variant', false, 'open'),
				space(3, 'variant', true, 'open')
			]),
			course('B', [space(4, 'base', true, 'closed'), space(5, 'host', true, 'open')])
		]);
		const groups = controller.groups ?? [];
		expect(groups.map((group) => group.spaces.map((entry) => entry.course.id))).toEqual([
			[1, 3, 2],
			[5, 4]
		]);
		expect(groups.map((group) => [group.shared, group.missing])).toEqual([
			[false, 1],
			[true, 1]
		]);
		expect(controller.pending.map((entry) => entry.course.id)).toEqual([3, 5]);
		expect(controller.complete).toBe(false);
	});

	it('subscribes to the own open spaces only, one at a time, and keeps the refusals', async () => {
		const controller = await loaded([
			course('A', [
				space(1, 'base', true, 'open'),
				space(2, 'variant', false, 'open'),
				space(3, 'module', true, 'open')
			])
		]);
		const seen: (typeof controller.progress)[] = [];
		vi.mocked(subscribe).mockImplementation((_, entry) => {
			seen.push(controller.progress);
			return Promise.resolve(entry.course.id !== 3);
		});
		await controller.subscribeAll();

		expect(vi.mocked(subscribe).mock.calls.map(([, entry]) => entry.course.id)).toEqual([1, 3]);
		expect(seen).toEqual([
			{ done: 0, total: 2 },
			{ done: 1, total: 2 }
		]);
		expect(controller.progress).toBeUndefined();
		expect(controller.busy).toBe(false);
		const [first, other, refused] = controller.courses?.[0].spaces ?? [];
		expect(controller.statusOf(first)).toBe('enrolled');
		expect(controller.statusOf(other)).toBe('open');
		expect(controller.statusOf(refused)).toBe('browser');
		expect(controller.refused).toEqual([refused]);
		expect(controller.pending).toEqual([]);
		/* A refused space is still the student's to finish in the browser. */
		expect(controller.groups?.[0].missing).toBe(1);
		expect(controller.complete).toBe(false);
	});

	it('is complete once every own space is followed, whatever the other splits', async () => {
		const controller = await loaded([
			course('A', [space(1, 'base', true, 'open'), space(2, 'variant', false, 'open')])
		]);
		vi.mocked(subscribe).mockResolvedValue(true);
		await controller.subscribe(controller.pending[0]);
		expect(controller.complete).toBe(true);
		expect(controller.groups?.[0].missing).toBe(0);
	});

	it('is loading a year until Moodle has answered for it or failed, and before the years are known', async () => {
		const answers = [
			Promise.withResolvers<CourseSpaces[]>(),
			Promise.withResolvers<CourseSpaces[]>()
		];
		vi.mocked(loadCourseSpaces).mockImplementation((_, [saved]) =>
			saved.adCod === 'A' ? answers[0].promise : answers[1].promise
		);
		const picks = {
			scope,
			selection: [{ adCod: 'A' }, { adCod: 'B' }] as SavedCourse[],
			courses: [
				{ code: 'A', courseYear: 2 },
				{ code: 'B', courseYear: 3 }
			] as CatalogCourse[]
		};
		const controller = new ElearningCoursesController();
		expect(controller.yearLoading(undefined)).toBe(true);
		const loads = controller.loadYears([picks], () => 2);
		expect([2, 3].map((year) => controller.yearLoading(year))).toEqual([true, true]);
		answers[0].resolve([course('A', [])]);
		await vi.waitFor(() => expect(controller.yearLoading(2)).toBe(false));
		expect(controller.yearLoading(3)).toBe(true);
		answers[1].reject(new Error('Moodle did not answer'));
		await loads;
		expect(controller.yearError(3)).toBeDefined();
		expect(controller.yearLoading(3)).toBe(false);
	});
});
