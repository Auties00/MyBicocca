import { describe, expect, it } from 'vitest';
import {
	careerLevel,
	careerStatus,
	normalizeUsername,
	preselectedCareerId,
	reconcileCareers,
	type Career,
	type CareerStatus
} from './account.ts';

function career(id: number, status: CareerStatus, academicYear: number): Career {
	return {
		id,
		enrollmentTraitId: id + 1,
		programId: 1,
		easyStaffProgramCode: null,
		academicYearEnrollmentId: 1,
		studentNumber: String(id),
		description: '',
		academicYear,
		status,
		level: null
	};
}

describe('normalizeUsername', () => {
	it('appends the campus domain to a short username only', () => {
		expect(normalizeUsername(' m.rossi99 ')).toBe('m.rossi99@campus.unimib.it');
		expect(normalizeUsername('mario.rossi@unimib.it')).toBe('mario.rossi@unimib.it');
	});
});

describe('careerStatus and careerLevel', () => {
	it('decode Esse3 codes', () => {
		expect(careerStatus('A')).toBe('active');
		expect(careerStatus('i')).toBe('provisional');
		expect(careerStatus('LAU')).toBe('graduated');
		expect(careerStatus('TRA')).toBe('interrupted');
		expect(careerStatus(null)).toBe('other');
		expect(careerStatus('X')).toBe('other');
		expect(careerLevel(' lm5 ')).toBe('singleCycle');
		expect(careerLevel('LM')).toBe('master');
		expect(careerLevel('L2')).toBe('bachelor');
		expect(careerLevel('L1')).toBe('bachelor');
		expect(careerLevel('D')).toBeNull();
	});
});

describe('preselectedCareerId', () => {
	const enrolled = (id: number, status: CareerStatus, enrollmentYear: number): Career => ({
		...career(id, status, 2020),
		academicYearEnrollmentId: enrollmentYear
	});

	it('preselects the active career enrolled most recently', () => {
		expect(
			preselectedCareerId([
				enrolled(1, 'other', 2025),
				enrolled(2, 'active', 2026),
				enrolled(3, 'active', 2024),
				enrolled(4, 'suspended', 2027)
			])
		).toBe(2);
		expect(preselectedCareerId([enrolled(7, 'active', 2026)])).toBe(7);
	});

	it('falls back to the open career started most recently when none is active', () => {
		expect(preselectedCareerId([career(1, 'graduated', 2019), career(2, 'suspended', 2022)])).toBe(
			2
		);
		expect(
			preselectedCareerId([
				career(1, 'other', 2021),
				career(2, 'graduated', 2024),
				career(3, 'suspended', 2023)
			])
		).toBe(3);
	});

	it('takes the latest career when none is open', () => {
		expect(
			preselectedCareerId([career(1, 'graduated', 2019), career(2, 'interrupted', 2022)])
		).toBe(2);
	});
});

describe('reconcileCareers', () => {
	it('reports new open careers and careers that ended', () => {
		const before = [career(1, 'active', 2022), career(4, 'graduated', 2015)];
		expect(
			reconcileCareers('a', before, [
				career(1, 'graduated', 2022),
				career(2, 'active', 2025),
				career(3, 'graduated', 2019),
				career(4, 'graduated', 2015)
			])
		).toEqual([
			{ type: 'career_ended', accountId: 'a', career: career(1, 'graduated', 2022) },
			{ type: 'new_career', accountId: 'a', career: career(2, 'active', 2025) }
		]);
		expect(reconcileCareers('a', before, [career(1, 'active', 2022)])).toEqual([]);
	});
});
