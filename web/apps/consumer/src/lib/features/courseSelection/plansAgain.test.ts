import { Esse3State3 } from '@mybicocca/data-api/esse3';
import { expect, it, vi } from 'vitest';
import type { Career } from '#lib/data/account.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';

vi.mock('./store.svelte.ts', () => ({ selectionStore: () => ({ load: async () => undefined }) }));

const { courseIndexQuery, invalidatePlans } = await import('./courseIndex.ts');
const { fetchQuery } = await import('./queries.ts');
const { invalidate } = await import('#lib/data/query.svelte.ts');

const COURSES = 20;
const asked = new Map<string, number>();
const answers: Record<string, unknown> = {
	getStudentPlanHeaders: [{ state: Esse3State3.Approved, planId: 1 }],
	getStudentPlan: { activity: [] },
	getRecordBookRows: Array.from({ length: COURSES }, (_, row) => ({
		activityChoiceId: row + 1,
		activityCode: `E${row}`,
		courseYear: 1
	})),
	getRecordBookPartitions: Array.from({ length: COURSES }, (_, row) => ({
		activityChoiceId: row + 1,
		partitionKey: { activityLogId: row, academicYearOfferId: 2025, domicilePartialCode: 'N0' }
	})),
	getTeachingUnitLogWithDetails: []
};
const group = new Proxy(
	{},
	{
		get: (_, name: string) => async () => {
			asked.set(name, (asked.get(name) ?? 0) + 1);
			return answers[name];
		}
	}
);
const careers = [{ id: 7, enrollmentTraitId: 70 }] as Career[];
const scope = {
	account: { id: 'a', careers },
	api: { esse3: new Proxy({}, { get: () => group }) }
} as unknown as SessionScope;

it('reads the plans again after a refresh, and none of their units', async () => {
	const index = courseIndexQuery(scope, careers, []);
	const read = async () => {
		asked.clear();
		invalidate(index.key);
		await fetchQuery(index);
		return Object.fromEntries(asked);
	};
	const PLAN = {
		getStudentPlanHeaders: 1,
		getStudentPlan: 1,
		getRecordBookRows: 1,
		getRecordBookPartitions: 1
	};
	expect(await read()).toEqual({ ...PLAN, getTeachingUnitLogWithDetails: COURSES });
	expect(await read()).toEqual({});
	invalidatePlans(scope, careers);
	expect(await read()).toEqual(PLAN);
});
