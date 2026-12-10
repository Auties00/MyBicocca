import { describe, expect, it } from 'vitest';
import type { PlanCourse } from './model.ts';
import { bulkProgramme, bulkProgrammes, careerYears, everyPage } from './requests.ts';

const course = (
	code: string,
	programCode: string | null,
	added = false
): Pick<PlanCourse, 'code' | 'programCode' | 'added'> => ({
	code,
	programCode,
	...(added ? { added: { name: code, offerYear: 2026, programCode, programName: null } } : {})
});

describe('careerYears', () => {
	it('spans the career from its first year to the one it is enrolled in', () => {
		expect(careerYears({ academicYearEnrollmentId: 2026, courseYear: 3 }, 2026)).toEqual([
			2026, 2025, 2024
		]);
		expect(careerYears({ academicYearEnrollmentId: 2026, courseYear: 1 }, 2026)).toEqual([2026]);
	});

	it('adds the current year to a career that ended before it', () => {
		expect(careerYears({ academicYearEnrollmentId: 2023, courseYear: 2 }, 2026)).toEqual([
			2026, 2023, 2022
		]);
	});

	it('falls back on the current year alone when the career says nothing', () => {
		expect(careerYears({ academicYearEnrollmentId: 0 }, 2026)).toEqual([2026]);
		expect(careerYears({ academicYearEnrollmentId: 0, courseYear: null }, 2026)).toEqual([2026]);
	});

	it('never goes back more than six years', () => {
		expect(careerYears({ academicYearEnrollmentId: 2026, courseYear: 40 }, 2026)).toHaveLength(6);
	});
});

describe('bulkProgrammes', () => {
	it("lists a course under the programme that offers it, else under the career's", () => {
		const programmes = bulkProgrammes(
			[course('A', 'E3101Q'), course('B', null), course('C', 'F1801Q'), course('D', 'F1801Q')],
			'E3101Q'
		);
		expect([...programmes]).toEqual([
			['A', 'E3101Q'],
			['B', 'E3101Q'],
			['C', 'F1801Q'],
			['D', 'F1801Q']
		]);
	});

	it('leaves out the only course of a programme, and the courses added from another', () => {
		const programmes = bulkProgrammes(
			[
				course('A', 'E3101Q'),
				course('B', 'E3101Q'),
				course('C', 'F1801Q'),
				course('X', 'E3101Q', true)
			],
			'E3101Q'
		);
		expect([...programmes.keys()]).toEqual(['A', 'B']);
	});

	it('leaves out a course no programme is known for', () => {
		expect(bulkProgrammes([course('A', null), course('B', null)], null).size).toBe(0);
	});
});

describe('bulkProgramme', () => {
	const programmes = new Map([['A', 'E3101Q']]);

	it("reads a plan course from its programme's answer up to the current year", () => {
		expect(bulkProgramme(programmes, 'A', 2024, 2026)).toBe('E3101Q');
		expect(bulkProgramme(programmes, 'A', 2026, 2026)).toBe('E3101Q');
	});

	it('asks by course for a later year, and for a course outside the plan', () => {
		expect(bulkProgramme(programmes, 'A', 2027, 2026)).toBeUndefined();
		expect(bulkProgramme(programmes, 'HOST', 2026, 2026)).toBeUndefined();
	});
});

describe('everyPage', () => {
	/** A list of `total` rows, with the starts it was asked for, round by round. */
	function list(total: number, size: number) {
		const rounds: number[][] = [];
		let round: number[] | undefined;
		const page = async (start: number) => {
			if (round === undefined) {
				const opened: number[] = [];
				round = opened;
				rounds.push(opened);
				queueMicrotask(() => (round = undefined));
			}
			round.push(start);
			await Promise.resolve();
			return Array.from(
				{ length: Math.max(0, Math.min(size, total - start)) },
				(_, i) => start + i
			);
		};
		return { page, rounds };
	}

	it('asks a short list once', async () => {
		const { page, rounds } = list(31, 100);
		expect(await everyPage(page, 100)).toHaveLength(31);
		expect(rounds).toEqual([[0]]);
	});

	it('asks a second page only after a full first one', async () => {
		const { page, rounds } = list(150, 100);
		expect(await everyPage(page, 100)).toEqual(Array.from({ length: 150 }, (_, i) => i));
		expect(rounds).toEqual([[0], [100]]);
	});

	it('asks the pages of a long list together, in growing rounds', async () => {
		const { page, rounds } = list(477, 100);
		expect(await everyPage(page, 100)).toEqual(Array.from({ length: 477 }, (_, i) => i));
		expect(rounds).toEqual([[0], [100], [200, 300], [400, 500, 600, 700]]);
	});

	it('ends on an empty page when the list fills its last one', async () => {
		const { page, rounds } = list(200, 100);
		expect(await everyPage(page, 100)).toHaveLength(200);
		expect(rounds).toEqual([[0], [100], [200, 300]]);
	});
});
