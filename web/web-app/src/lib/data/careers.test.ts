import { describe, expect, it } from 'vitest';
import type { Career, CareerLevel, CareerStatus } from './account.ts';
import {
	careerFromParam,
	careerParam,
	careerShortLabels,
	isOpenCareer,
	leadCareer,
	orderedCareers
} from './careers.ts';

function career(
	id: number,
	description: string,
	level: CareerLevel | null,
	status: CareerStatus,
	academicYear: number
): Career {
	return {
		id,
		enrollmentTraitId: id + 1,
		programId: 1,
		easyStaffProgramCode: null,
		academicYearEnrollmentId: academicYear * 10,
		studentNumber: '914656',
		description,
		academicYear,
		status,
		level
	};
}

describe('isOpenCareer', () => {
	it('keeps active, suspended and provisional careers open, and nothing else', () => {
		expect(isOpenCareer({ status: 'active' })).toBe(true);
		expect(isOpenCareer({ status: 'suspended' })).toBe(true);
		expect(isOpenCareer({ status: 'provisional' })).toBe(true);
		expect(isOpenCareer({ status: 'graduated' })).toBe(false);
		expect(isOpenCareer({ status: 'other' })).toBe(false);
	});
});

describe('careerShortLabels', () => {
	it('names the programme in title case with its level', () => {
		const labels = careerShortLabels([
			career(1, 'INFORMATICA', 'bachelor', 'other', 2021),
			career(2, 'INFORMATICA', 'master', 'active', 2024),
			career(3, 'MEDICINA E CHIRURGIA', 'singleCycle', 'active', 2025),
			career(4, 'DOTTORATO IN FISICA', null, 'active', 2025)
		]);
		expect([...labels.values()]).toEqual([
			'Informatica L',
			'Informatica LM',
			'Medicina e Chirurgia LMCU',
			'Dottorato in Fisica'
		]);
	});

	it('adds the enrolment year when two careers would read the same', () => {
		const labels = careerShortLabels([
			career(1, 'INFORMATICA', 'bachelor', 'other', 2020),
			career(2, 'INFORMATICA', 'bachelor', 'active', 2023)
		]);
		expect(labels.get(1)).toBe('Informatica L 2020');
		expect(labels.get(2)).toBe('Informatica L 2023');
	});
});

describe('orderedCareers', () => {
	it('lists open careers first, then closed ones, the latest enrolment first in each', () => {
		const order = orderedCareers([
			career(1, 'A', 'bachelor', 'other', 2018),
			career(2, 'B', 'bachelor', 'active', 2021),
			career(3, 'C', 'master', 'graduated', 2022),
			career(4, 'D', 'master', 'suspended', 2024)
		]).map((item) => item.id);
		expect(order).toEqual([4, 2, 3, 1]);
	});
});

describe('leadCareer', () => {
	it('is the newest open career, else the newest closed one', () => {
		expect(
			leadCareer([
				career(1, 'A', 'bachelor', 'active', 2019),
				career(2, 'B', 'master', 'other', 2024)
			])?.id
		).toBe(1);
		expect(
			leadCareer([
				career(1, 'A', 'bachelor', 'other', 2019),
				career(2, 'B', 'master', 'other', 2024)
			])?.id
		).toBe(2);
		expect(leadCareer([])).toBeUndefined();
	});
});

describe('careerParam and careerFromParam', () => {
	const coded = (id: number, code: string | null, status: CareerStatus, year: number): Career => ({
		...career(id, 'INFORMATICA', 'bachelor', status, year),
		easyStaffProgramCode: code
	});

	it('names a career by its programme code, in lower case', () => {
		const careers = [coded(1, 'E3101Q', 'other', 2020), coded(2, 'F1801Q', 'active', 2024)];
		expect(careerParam(careers[0], careers)).toBe('e3101q');
		expect(careerFromParam('E3101Q', careers)?.id).toBe(1);
		expect(careerFromParam('f1801q', careers)?.id).toBe(2);
	});

	it('falls back to the career id where the code repeats or is missing', () => {
		const careers = [
			coded(7, 'E3101Q', 'other', 2018),
			coded(8, 'E3101Q', 'active', 2022),
			coded(9, null, 'active', 2023)
		];
		expect(careerParam(careers[0], careers)).toBe('7');
		expect(careerParam(careers[2], careers)).toBe('9');
		expect(careerFromParam('7', careers)?.id).toBe(7);
		expect(careerFromParam('e3101q', careers)?.id).toBe(8);
	});

	it('names nothing for an unknown or empty value', () => {
		const careers = [coded(1, 'E3101Q', 'active', 2020)];
		expect(careerFromParam('x', careers)).toBeUndefined();
		expect(careerFromParam('', careers)).toBeUndefined();
		expect(careerFromParam(null, careers)).toBeUndefined();
	});
});
