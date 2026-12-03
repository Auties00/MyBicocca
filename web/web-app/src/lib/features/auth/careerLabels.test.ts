import { describe, expect, it } from 'vitest';
import type { Career } from '#lib/data/account.ts';
import { m } from '#lib/paraglide/messages.js';
import { careerGroups, careerView } from './careerLabels.ts';

const career = (overrides: Partial<Career> = {}): Career => ({
	id: 1,
	enrollmentTraitId: 10,
	programId: 100,
	easyStaffProgramCode: 'F1801Q',
	academicYearEnrollmentId: 2025,
	studentNumber: '925123',
	description: 'INFORMATICA',
	academicYear: 2025,
	status: 'active',
	level: 'master',
	courseYear: 1,
	statusReason: null,
	...overrides
});

const factsOf = (overrides: Partial<Career>) =>
	careerView(career(overrides)).facts.map((fact) => [fact.label, fact.value]);

describe('careerView', () => {
	it('names an open career by programme, degree and code, with its year of the degree', () => {
		const view = careerView(career());
		expect(view.title).toBe('Informatica');
		expect(view.degree).toBe(m.auth_career_level_master());
		expect(view.code).toBe('F1801Q');
		expect(view.ended).toBe(false);
		expect(view.status).toMatchObject({ label: m.auth_career_status_active(), tone: 'success' });
		expect(view.facts.map((fact) => [fact.label, fact.value])).toEqual([
			[m.auth_career_fact_course_year(), '1'],
			[m.auth_career_fact_enrolled(), '2025/26'],
			[m.auth_career_fact_number(), '925123']
		]);
	});

	it('gives a closed career the reason Esse3 closed it for, not a year of the degree', () => {
		const view = careerView(
			career({
				status: 'graduated',
				level: 'bachelor',
				courseYear: 3,
				statusReason: 'Cons. Titolo'
			})
		);
		expect(view.ended).toBe(true);
		expect(view.degree).toBe(m.auth_career_level_bachelor());
		expect(view.status).toMatchObject({ label: m.shell_career_graduated(), tone: 'gold' });
		expect(view.facts.map((fact) => [fact.label, fact.value])).toEqual([
			[m.auth_career_fact_enrolled(), '2025/26'],
			[m.auth_career_fact_number(), '925123'],
			[m.auth_career_fact_reason(), 'Cons. Titolo']
		]);
	});

	it('keeps the reason of an open career to itself', () => {
		expect(factsOf({ statusReason: 'Immatricolato' })).not.toContainEqual([
			m.auth_career_fact_reason(),
			'Immatricolato'
		]);
	});

	it('calls a status the app has no name for closed', () => {
		const view = careerView(career({ status: 'other', statusReason: 'Rinuncia' }));
		expect(view.status).toMatchObject({ label: m.auth_career_status_closed(), tone: 'neutral' });
		expect(view.ended).toBe(true);
	});

	it('leaves out what Esse3 did not send', () => {
		const view = careerView(
			career({
				description: '',
				level: null,
				easyStaffProgramCode: null,
				studentNumber: '',
				academicYear: 0,
				courseYear: null
			})
		);
		expect(view.title).toBe(m.auth_career_fallback({ id: 1 }));
		expect(view.degree).toBeUndefined();
		expect(view.code).toBeUndefined();
		expect(view.facts).toEqual([]);
	});
});

describe('careerGroups', () => {
	it('parts the open careers from the ended ones, each in the order given', () => {
		const careers = [
			career({ id: 1, status: 'active' }),
			career({ id: 2, status: 'graduated' }),
			career({ id: 3, status: 'suspended' }),
			career({ id: 4, status: 'other' }),
			career({ id: 5, status: 'provisional' })
		];
		const groups = careerGroups(careers);
		expect(groups.open.map((item) => item.id)).toEqual([1, 3, 5]);
		expect(groups.ended.map((item) => item.id)).toEqual([2, 4]);
	});
});
