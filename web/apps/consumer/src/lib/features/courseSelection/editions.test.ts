import { describe, expect, it } from 'vitest';
import {
	lecturersOf,
	ownPartitions,
	ownUnitIds,
	partitionsByCourse,
	partitionsFromRows,
	programmesOf,
	rankedPeriod,
	semesterRank,
	withHostDates,
	withUnitDetails,
	type WireLogisticsRow,
	type WirePartitionKey,
	type WireUnitDetail
} from './editions.ts';

const key = (
	unitId: number,
	code: string,
	overrides: Partial<WirePartitionKey> = {}
): WirePartitionKey => ({
	academicYearOfferId: 2026,
	activityLogId: unitId,
	domicilePartialCode: code,
	domicilePartialDescription: `${code} description`,
	invoicePartialCode: 'CLA',
	partialCode: 'S1',
	...overrides
});

const logistics = (
	unitId: number,
	code: string,
	overrides: Partial<WireLogisticsRow> = {},
	keyOverrides: Partial<WirePartitionKey> = {}
): WireLogisticsRow => ({
	startDate: '28/09/2026 00:00:00',
	endDate: '08/01/2027 00:00:00',
	physicalTeachingActivityKey: { courseOfStudyCode: 'E3101Q' },
	partitionKey: key(unitId, code, keyOverrides),
	...overrides
});

const unit = (
	code: string,
	areaId: number,
	units: [udCod: string, adCod: string, cdsCod: string, master: number][],
	keyOverrides: Partial<WirePartitionKey> = {}
): WireUnitDetail => ({
	uGovAreaId: areaId,
	partitionKey: key(0, code, keyOverrides),
	lecturers: [],
	syllabusTeachingUnit: units.map(([udCod, adCod, cdsCod, master]) => ({
		masterFlag: master,
		contextualizedTeachingUnitKey: {
			teachingUnitCode: udCod,
			contextualizedTeachingActivityKey: { activityCode: adCod, courseOfStudyCode: cdsCod }
		}
	}))
});

describe('partitionsFromRows', () => {
	it('reads one partition per unit and code, with its dates and programme', () => {
		const partitions = partitionsFromRows(
			[logistics(37494, 'T1'), logistics(37494, 'T1GEA'), logistics(37494, 'T2')],
			2026
		);
		expect(partitions.map((partition) => partition.code)).toEqual(['T1', 'T1GEA', 'T2']);
		expect(partitions[0]).toEqual({
			unitId: 37494,
			year: 2026,
			code: 'T1',
			description: 'T1 description',
			factor: 'CLA',
			period: 'S1',
			start: '2026-09-28',
			end: '2027-01-08',
			programCode: 'E3101Q',
			detailed: false,
			areaIds: [],
			unitCodes: [],
			ownUnitCodes: [],
			hosts: []
		});
	});

	it('spans a partition listed for two periods from its first day to its last', () => {
		const [partition, ...rest] = partitionsFromRows(
			[
				logistics(1, 'N0', { startDate: '01/03/2027 00:00:00', endDate: '11/06/2027 00:00:00' }),
				logistics(1, 'N0')
			],
			2026
		);
		expect(rest).toEqual([]);
		expect([partition.start, partition.end]).toEqual(['2026-09-28', '2027-06-11']);
	});
});

describe('withUnitDetails', () => {
	it('adds the uGovArIds, the udCods and those of the course itself', () => {
		/* Modelli e Computazione: two modules, each with its own EasyStaff code. */
		const listed = partitionsFromRows([logistics(40001, 'N0')], 2026);
		const [partition] = withUnitDetails(
			listed,
			new Map([
				[
					40001,
					[
						unit('N0', 516922, [['F1802Q15101', 'F1802Q151', 'F1802Q', 1]]),
						unit('N0', 516923, [['F1802Q15102', 'F1802Q151', 'F1802Q', 1]])
					]
				]
			]),
			'F1802Q151',
			2026
		);
		expect(partition).toMatchObject({
			detailed: true,
			areaIds: [516922, 516923],
			unitCodes: ['F1802Q15101', 'F1802Q15102'],
			ownUnitCodes: ['F1802Q15101', 'F1802Q15102'],
			hosts: [],
			start: '2026-09-28'
		});
	});

	it("finds a shared course's unit through the student's partition, with its host", () => {
		/* Matematica II 2024/25 (E3101Q142), taught by ESM01Q005: no logistics under its own code. */
		const [partition, ...rest] = withUnitDetails(
			[],
			new Map([
				[
					28447,
					[
						unit(
							'N0',
							498586,
							[
								['ESM01Q005M', 'ESM01Q005', 'ESM01Q', 1],
								['E3101Q142M', 'E3101Q142', 'E3101Q', 0]
							],
							{ academicYearOfferId: 2024, partialCode: 'S2', invoicePartialCode: 'N0' }
						)
					]
				]
			]),
			'E3101Q142',
			2024
		);
		expect(rest).toEqual([]);
		expect(partition).toMatchObject({
			unitId: 28447,
			year: 2024,
			code: 'N0',
			period: 'S2',
			start: null,
			programCode: 'ESM01Q',
			areaIds: [498586],
			unitCodes: ['ESM01Q005M', 'E3101Q142M'],
			ownUnitCodes: ['E3101Q142M'],
			hosts: ['ESM01Q005']
		});

		/* Its dates and programme come from the host's logistics rows. */
		const hostRows = partitionsFromRows(
			[
				logistics(
					28447,
					'N0',
					{
						startDate: '26/02/2025 00:00:00',
						endDate: '21/06/2025 00:00:00',
						physicalTeachingActivityKey: { courseOfStudyCode: 'ESM01Q' }
					},
					{ academicYearOfferId: 2024 }
				),
				logistics(99999, 'N0')
			],
			2024
		);
		expect(withHostDates([partition], hostRows)[0]).toMatchObject({
			start: '2025-02-26',
			end: '2025-06-21',
			programCode: 'ESM01Q'
		});
	});
});

describe('own partitions', () => {
	it('keeps the partitions the transcript names, by row and year', () => {
		const own = ownPartitions([
			{ activityChoiceId: 10748187, partitionKey: key(28447, 'N0', { academicYearOfferId: 2024 }) },
			{ activityChoiceId: 11167682, partitionKey: key(33982, 'N0', { academicYearOfferId: 2025 }) },
			{ activityChoiceId: 5, partitionKey: null },
			{ activityChoiceId: 6, partitionKey: key(1, 'N0', { activityLogId: null }) }
		]);
		expect(own).toEqual([
			{ rowId: 10748187, unitId: 28447, year: 2024, code: 'N0' },
			{ rowId: 11167682, unitId: 33982, year: 2025, code: 'N0' }
		]);
		expect(ownUnitIds(own, 10748187, 2024)).toEqual([28447]);
		expect(ownUnitIds(own, 10748187, 2025)).toEqual([]);
		expect(ownUnitIds(own, null, 2024)).toEqual([]);
	});
});

describe('semesters and programmes', () => {
	it('ranks the first semester first and a course with no lessons last', () => {
		const ranks = [
			[{ period: 'S2' }],
			[{ period: 'S1' }, { period: 'S2' }],
			[{ period: 'A1' }],
			[]
		];
		expect(ranks.map(semesterRank)).toEqual([3, 1, 2, 9]);
	});

	it('names the period a rank stands for', () => {
		expect([1, 2, 3].map(rankedPeriod)).toEqual(['S1', 'A1', 'S2']);
		expect(rankedPeriod(8)).toBeUndefined();
		expect(rankedPeriod(9)).toBeUndefined();
	});

	it("reads the career's programme and the partitions' own, each once", () => {
		expect(
			programmesOf('E3101Q', [
				{ programCode: 'E3101Q' },
				{ programCode: 'ESM01Q' },
				{ programCode: null }
			])
		).toEqual(['E3101Q', 'ESM01Q']);
		expect(programmesOf(null, [{ programCode: 'ESM01Q' }])).toEqual(['ESM01Q']);
	});
});

describe('partitionsByCourse', () => {
	const of = (adCod: string | null, unitId: number, code: string, start?: string, adId = 1) =>
		logistics(unitId, code, {
			physicalTeachingActivityKey: {
				courseOfStudyCode: 'E3101Q',
				activityCode: adCod,
				activityId: adId
			},
			...(start === undefined ? {} : { startDate: start })
		});
	const rows = [
		of('E3101Q128', 1, 'T2'),
		of('E3101Q113', 7, 'N0'),
		of('E3101Q128', 1, 'T1GEA'),
		of('E3101Q128', 1, 'T1'),
		of('E3101Q128', 1, 'T1', '01/03/2027 00:00:00'),
		of(null, 9, 'N0')
	];

	it("gives each course of a programme's rows what its own rows alone would", () => {
		const byCourse = partitionsByCourse(rows, 2026);
		expect(Object.keys(byCourse).sort()).toEqual(['E3101Q113', 'E3101Q128']);
		for (const adCod of Object.keys(byCourse)) {
			const own = rows.filter((row) => row.physicalTeachingActivityKey?.activityCode === adCod);
			const alone = partitionsFromRows(own, 2026);
			expect(byCourse[adCod]).toEqual(alone.sort((x, y) => x.code.localeCompare(y.code, 'en')));
		}
	});

	it("orders a course's partitions as its own rows come: by `adId`, then by code", () => {
		expect(partitionsByCourse(rows, 2026).E3101Q128.map(({ code }) => code)).toEqual([
			'T1',
			'T1GEA',
			'T2'
		]);
		const shared = [of('A', 5, 'TUGLC', undefined, 9), of('A', 3, 'TUGLA', undefined, 4)];
		shared.push(of('A', 5, 'TUGLA', undefined, 9));
		expect(partitionsByCourse(shared, 2026).A.map(({ unitId, code }) => [unitId, code])).toEqual([
			[3, 'TUGLA'],
			[5, 'TUGLA'],
			[5, 'TUGLC']
		]);
	});

	it('lists a course whose rows name no partition, with none', () => {
		const row = { ...of('E3101Q999', 1, 'N0'), partitionKey: null };
		expect(partitionsByCourse([row], 2026)).toEqual({ E3101Q999: [] });
	});
});

describe('lecturersOf', () => {
	const taught = (code: string, ...lecturers: [name: string | null, surname: string | null][]) => ({
		...unit(code, 1, []),
		lecturers: lecturers.map(([name, surname]) => ({ name, surname }))
	});
	const details = [
		taught('T1', ['PAOLA', 'BONIZZONI'], ['ALBERTO', "D'ANGELO"]),
		taught('T2', ['RAFFAELLA', 'RIZZI'], ['PAOLA', 'BONIZZONI']),
		taught('T1GEA', [null, 'FERRI'], [null, null])
	];

	it('names the lecturers of the partitions shown, each once', () => {
		expect(lecturersOf(details, () => true)).toEqual([
			'Paola Bonizzoni',
			"Alberto D'Angelo",
			'Raffaella Rizzi',
			'Ferri'
		]);
		expect(lecturersOf(details, (code) => code === 'T2')).toEqual([
			'Raffaella Rizzi',
			'Paola Bonizzoni'
		]);
	});
});
