import { describe, expect, it, vi } from 'vitest';
import type { CareerScope } from '#lib/data/session.svelte.ts';
import { calendarIndex, careerIndexQuery } from './courseIndex.ts';
import type { WireUnitDetail } from './editions.ts';
import type { OwnPartition, PlanCourse, SavedCourse } from './model.ts';

const plan: PlanCourse[] = [];
const own: OwnPartition[] = [];
const units = new Map<number, WireUnitDetail[]>();
let saved: SavedCourse[] | undefined;

vi.mock('./queries.ts', () => ({
	fetchQuery: <T>(options: { load: () => Promise<T> }) => options.load(),
	planCoursesQuery: () => ({ key: ['plan'], load: async () => plan }),
	ownPartitionsQuery: () => ({ key: ['own'], load: async () => own }),
	unitQuery: (_scope: unknown, unitId: number) => ({
		key: ['unit', unitId],
		load: async () => units.get(unitId) ?? []
	})
}));
vi.mock('./store.svelte.ts', () => ({
	selectionStore: () => ({ load: async () => saved })
}));

const course = (code: string, courseYear: number, rowId: number | null): PlanCourse => ({
	code,
	name: code,
	courseYear,
	offerYear: 2025,
	programCode: 'E3101Q',
	status: 'passed',
	grade: null,
	cumLaude: false,
	rowId
});

/** A unit of `adCod` whose syllabus names `master` as the course that teaches it. */
function sharedUnit(adCod: string, master: string, year: number): WireUnitDetail[] {
	const key = (activityCode: string) => ({
		teachingUnitCode: `${activityCode}M`,
		contextualizedTeachingActivityKey: { activityCode, courseOfStudyCode: null }
	});
	return [
		{
			uGovAreaId: 1,
			lecturers: [],
			partitionKey: {
				academicYearOfferId: year,
				activityLogId: 9,
				domicilePartialCode: 'N0',
				domicilePartialDescription: null,
				invoicePartialCode: 'N0',
				partialCode: 'S1'
			},
			syllabusTeachingUnit: [
				{ masterFlag: 1, contextualizedTeachingUnitKey: key(master) },
				{ masterFlag: 0, contextualizedTeachingUnitKey: key(adCod) }
			]
		}
	];
}

const scope = { account: { id: 'a' }, career: { id: 1 } } as unknown as CareerScope;

describe('careerIndexQuery', () => {
	it("finds a shared course's host through the student's own unit, by year", async () => {
		plan.push(course('E3101Q142', 2, 11), course('E3101Q101', 1, 12), course('E3101Q199', 3, null));
		own.push(
			{ rowId: 11, unitId: 501, year: 2025, code: 'N0' },
			{ rowId: 12, unitId: 502, year: 2024, code: 'N0' }
		);
		units.set(501, sharedUnit('E3101Q142', 'ESM02Q005', 2025));
		saved = [
			{
				adCod: 'E4104B012',
				added: { name: 'BASI DI DATI', offerYear: 2025, programCode: 'E4104B', programName: null }
			}
		];
		const index = await careerIndexQuery(scope).load();
		expect(index).toEqual([
			{
				code: 'E3101Q142',
				courseYear: 2,
				hosts: [{ year: 2025, code: 'ESM02Q005' }],
				added: false
			},
			{ code: 'E3101Q101', courseYear: 1, hosts: [], added: false },
			{ code: 'E3101Q199', courseYear: 3, hosts: [], added: false },
			{ code: 'E4104B012', courseYear: 1, hosts: [], added: true }
		]);
	});
});

describe('calendarIndex', () => {
	it("reaches a shared course's host through the sharer's units", async () => {
		units.set(601, sharedUnit('E3101Q142', 'ESM01Q005', 2024));
		const index = await calendarIndex({} as CareerScope, {
			courses: [
				{
					adCod: 'E3101Q142',
					name: 'Matematica II',
					offerYear: 2024,
					courseYear: 2,
					programCode: null,
					stream: null,
					exerciseGroup: null,
					labGroup: null,
					unitIds: [601]
				}
			]
		});
		expect(index).toEqual([
			{ code: 'E3101Q142', courseYear: 2, hosts: [{ year: 2024, code: 'ESM01Q005' }], added: false }
		]);
	});
});
