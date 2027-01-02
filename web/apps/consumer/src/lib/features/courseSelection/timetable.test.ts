import { describe, expect, it } from 'vitest';
import type { Partition, SplitSelection } from './model.ts';
import {
	applySplit,
	areaIdOf,
	courseCells,
	lessonCodes,
	partitionsWithLessonCodes,
	timetableCells,
	type TimetableCell,
	type WireScheduleCell
} from './timetable.ts';

const partition = (code: string, overrides: Partial<Partition> = {}): Partition => ({
	unitId: 1,
	year: 2025,
	code,
	description: null,
	factor: 'CLA',
	period: 'S1',
	start: null,
	end: null,
	programCode: 'E3101Q',
	detailed: true,
	areaIds: [],
	unitCodes: [],
	ownUnitCodes: [],
	hosts: [],
	...overrides
});

const cell = (
	id: string,
	subjectCode: string,
	generalCode: string | null = null
): TimetableCell => ({
	id,
	subjectCode,
	generalCode,
	date: '2025-10-01',
	start: 510,
	end: 630,
	roomCode: null,
	buildingCode: null,
	mapsUrl: null,
	cancelled: false,
	teachers: []
});

const ids = (cells: readonly { cell: TimetableCell }[]) => cells.map((entry) => entry.cell.id);

describe('areaIdOf', () => {
	it('reads the uGovArId behind an EasyStaff code, with or without a suffix', () => {
		expect(areaIdOf('EC498586')).toBe(498586);
		expect(areaIdOf('EC509287-GR1')).toBe(509287);
		expect(areaIdOf('EC509287-GR2')).toBe(509287);
		expect(areaIdOf('EC516922_2')).toBe(516922);
	});

	it('reads no id from any other code', () => {
		expect(areaIdOf('E3101Q117')).toBeNull();
		expect(areaIdOf('EC509287-T1')).toBeNull();
		expect(areaIdOf('XEC509287')).toBeNull();
		expect(areaIdOf('')).toBeNull();
	});
});

describe('courseCells', () => {
	it('matches by EC<uGovArId> (key A), whatever suffix the code has', () => {
		/* Business Intelligence 2025/26: one unit, two EasyStaff groups. */
		const course = { code: 'E3101Q117', partitions: [partition('N0', { areaIds: [509287] })] };
		const matched = courseCells(course, [
			cell('1', 'EC509287-GR1'),
			cell('2', 'EC509287-GR2'),
			cell('3', 'EC509279')
		]);
		expect(ids(matched)).toEqual(['1', '2']);
		expect(matched.every((entry) => entry.partition?.code === 'N0')).toBe(true);
	});

	it('matches by CodiceGenerale (key B): the adCod, or a udCod of the partitions', () => {
		const course = {
			code: 'E3101Q130',
			partitions: [partition('N0', { unitCodes: ['E3101Q130M'] })]
		};
		const matched = courseCells(course, [
			cell('1', 'EC600001', 'E3101Q130'),
			cell('2', 'EC600002', 'E3101Q130M'),
			cell('3', 'EC600003', 'E3101Q13'),
			cell('4', 'EC600004', null)
		]);
		expect(ids(matched)).toEqual(['1', '2']);
		expect(matched.every((entry) => entry.partition === null)).toBe(true);
	});

	it('counts a lesson once when it is listed under the course and under its host', () => {
		/* Matematica II 2024/25: EC498586 is its unit, EC499730 the host's listing of the same lessons. */
		const course = {
			code: 'E3101Q142',
			partitions: [
				partition('N0', {
					areaIds: [498586],
					unitCodes: ['ESM01Q005M', 'E3101Q142M'],
					hosts: ['ESM01Q005']
				})
			]
		};
		const matched = courseCells(course, [
			cell('7001', 'EC499730', 'ESM01Q005M'),
			cell('7002', 'EC499730', 'ESM01Q005M'),
			cell('7001', 'EC498586', 'E3101Q142M'),
			cell('7002', 'EC498586', 'E3101Q142M')
		]);
		expect(ids(matched)).toEqual(['7001', '7002']);
		/* The copy that names the partition wins, so the split can still filter it. */
		expect(matched.map((entry) => entry.cell.subjectCode)).toEqual(['EC498586', 'EC498586']);
		expect(matched.every((entry) => entry.partition?.code === 'N0')).toBe(true);
	});

	it('matches nothing by name or by a code that only contains the id', () => {
		const course = { code: 'E3101Q117', partitions: [partition('N0', { areaIds: [509287] })] };
		expect(courseCells(course, [cell('1', 'EC5092870'), cell('2', 'EC50928')])).toEqual([]);
	});
});

describe('applySplit', () => {
	/* Ricerca Operativa 2025/26. */
	const partitions = [
		partition('T1', { areaIds: [509281] }),
		partition('T1GEA', { areaIds: [509282] }),
		partition('T2', { areaIds: [509284] }),
		partition('T2GEA', { areaIds: [509285] }),
		partition('T1GLA'),
		partition('T2GLA')
	];
	const course = { code: 'E3101Q128', partitions };
	const cells = [
		cell('1', 'EC509281', 'E3101Q128'),
		cell('2', 'EC509282', 'E3101Q128'),
		cell('3', 'EC509284', 'E3101Q128'),
		cell('4', 'EC509285', 'E3101Q128'),
		cell('5', 'EC999999', 'E3101Q128')
	];
	const matched = courseCells(course, cells);

	it('shows every lesson while no split is chosen', () => {
		expect(ids(applySplit(matched, {}, partitions))).toEqual(['1', '2', '3', '4', '5']);
	});

	it("keeps the chosen stream's lessons, and those with no partition", () => {
		expect(ids(applySplit(matched, { stream: 'T1' }, partitions))).toEqual(['1', '2', '5']);
		expect(ids(applySplit(matched, { stream: 'T2' }, partitions))).toEqual(['3', '4', '5']);
	});

	describe('a session several groups hold together', () => {
		/* Algebra lineare e geometria, 16 April 2025: event 1253035 under four exercise groups. */
		const groups = [
			partition('T1', { areaIds: [499200] }),
			partition('T1GEA', { areaIds: [499201] }),
			partition('T1GEB', { areaIds: [499202] }),
			partition('T2', { areaIds: [499203] }),
			partition('T2GEA', { areaIds: [499204] }),
			partition('T2GEB', { areaIds: [499205] })
		];
		const algebra = { code: 'E3101Q132', partitions: groups };
		const listed = ['EC499201', 'EC499202', 'EC499204', 'EC499205'].map((code) =>
			cell('1253035', code, 'E3101Q132M')
		);
		const shown = (order: TimetableCell[], selection: SplitSelection) =>
			applySplit(courseCells(algebra, order), selection, groups).map((entry) => [
				entry.cell.subjectCode,
				entry.partition?.code
			]);

		it('keeps every partition the event is listed under, in their order', () => {
			const matched = courseCells(algebra, [...listed].reverse());
			expect(matched.map((entry) => entry.partition?.code)).toEqual([
				'T1GEA',
				'T1GEB',
				'T2GEA',
				'T2GEB'
			]);
		});

		it('shows it once, as the first partition that passes the split, whatever the order', () => {
			for (const order of [listed, [...listed].reverse()]) {
				expect(shown(order, {})).toEqual([['EC499201', 'T1GEA']]);
				expect(shown(order, { stream: 'T1', exerciseGroup: 'T1GEA' })).toEqual([
					['EC499201', 'T1GEA']
				]);
				expect(shown(order, { stream: 'T2', exerciseGroup: 'T2GEB' })).toEqual([
					['EC499205', 'T2GEB']
				]);
				expect(shown(order, { stream: 'T2' })).toEqual([['EC499204', 'T2GEA']]);
			}
		});

		it('prefers a copy that names a partition to one that names none', () => {
			const hosted = [cell('1253035', 'EC777777', 'E3101Q132M'), ...listed];
			expect(shown(hosted, { stream: 'T2', exerciseGroup: 'T2GEB' })).toEqual([
				['EC499205', 'T2GEB']
			]);
		});
	});

	it('finds the partitions that have lessons: the lab groups have none', () => {
		const codes = cells.map(({ subjectCode }) => subjectCode);
		expect(partitionsWithLessonCodes(partitions, codes)).toEqual(
			new Set(['T1', 'T1GEA', 'T2', 'T2GEA'])
		);
		/* The same partitions the lessons themselves name. */
		expect(new Set(matched.flatMap(({ partition }) => partition?.code ?? []))).toEqual(
			partitionsWithLessonCodes(partitions, codes)
		);
		expect(partitionsWithLessonCodes(partitions, ['EC509281-GR2', 'EC509285_1'])).toEqual(
			new Set(['T1', 'T2GEA'])
		);
	});

	it('cannot tell while nothing is published, or nothing names a partition', () => {
		expect(partitionsWithLessonCodes(partitions, [])).toBeUndefined();
		expect(partitionsWithLessonCodes(partitions, ['EC999999', 'OPENDAY'])).toBeUndefined();
	});
});

describe('lessonCodes', () => {
	it('lists each subject with slots once, slots without a code left out', () => {
		expect(
			lessonCodes([
				{ subjectCode: 'EC509281' },
				{ subjectCode: 'EC509281' },
				{ subjectCode: 'EC509282-GR1' },
				{ subjectCode: null },
				{ subjectCode: '' }
			])
		).toEqual(['EC509281', 'EC509282-GR1']);
	});
});

describe('timetableCells', () => {
	const wire = (overrides: Partial<WireScheduleCell> = {}): WireScheduleCell => ({
		type: 'Lezione',
		id: '1460001',
		subjectCode: 'EC509287-GR1',
		generalCode: 'E3101Q117',
		date: { toString: () => '2026-03-02' },
		startTime: { hour: 8, minute: 30 },
		endTime: { hour: 10, minute: 30 },
		roomCode: 'U24-C2',
		buildingCode: ' U24 ',
		mapsUrl: null,
		status: '0',
		teacherNames: [' FERRI PAOLO ', ''],
		...overrides
	});

	it('keeps what the calendar and the matching read of a lesson', () => {
		expect(timetableCells([wire()])).toEqual([
			{
				id: '1460001',
				subjectCode: 'EC509287-GR1',
				generalCode: 'E3101Q117',
				date: '2026-03-02',
				start: 510,
				end: 630,
				roomCode: 'U24-C2',
				buildingCode: 'U24',
				mapsUrl: null,
				cancelled: false,
				teachers: ['FERRI PAOLO']
			}
		]);
		expect(timetableCells([wire({ status: '1' })])[0].cancelled).toBe(true);
	});

	it('leaves out closures, events without a subject code and incomplete cells', () => {
		expect(
			timetableCells([
				wire({ type: 'chiusura_type' }),
				wire({ subjectCode: null }),
				wire({ subjectCode: '' }),
				wire({ startTime: null }),
				wire({ id: null })
			])
		).toEqual([]);
	});
});
