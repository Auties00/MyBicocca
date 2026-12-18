import { describe, expect, it } from 'vitest';
import type { Career } from '#lib/data/account.ts';
import type { ExternalCalendar } from './model.ts';
import { calendarTree, nodeEntries, nodeVisibility } from './tree.ts';

const career = (id: number, status: Career['status'], academicYear: number): Career => ({
	id,
	enrollmentTraitId: id + 1,
	programId: 10161,
	easyStaffProgramCode: 'E3101Q',
	academicYearEnrollmentId: academicYear,
	studentNumber: '914656',
	description: 'INFORMATICA',
	academicYear,
	status,
	level: status === 'active' ? 'master' : 'bachelor'
});

const external: ExternalCalendar = {
	id: 'f1',
	kind: 'imported',
	name: 'Lezioni di Giulia',
	academicYear: 2026,
	programCode: 'E4102B',
	programName: null,
	include: { lessons: true, exams: false },
	courses: [],
	sortOrder: 0,
	createdAt: '2026-12-01T00:00:00.000Z',
	updatedAt: '2026-12-01T00:00:00.000Z',
	deletedAt: null
};

const careers = [career(1, 'other', 2021), career(2, 'active', 2024)];

describe('calendarTree', () => {
	it('puts a sub-group per career in the account, open careers first, then its own feeds', () => {
		const tree = calendarTree({ careers, calendars: [external], views: [], otherDeadlines: false });
		expect(tree.account.careers.map((node) => node.label)).toEqual([
			'Informatica LM',
			'Informatica L'
		]);
		expect(tree.account.entries.map((entry) => entry.id)).toEqual([
			'account/appointment',
			'account/library'
		]);
		expect(tree.calendars[0].entries.map((entry) => entry.id)).toEqual(['folder:f1/lesson']);
		expect(tree.entries.map((entry) => entry.id)).toEqual([
			'career:2/lesson',
			'career:2/exam',
			'career:2/deadline',
			'career:1/lesson',
			'career:1/exam',
			'career:1/deadline',
			'account/appointment',
			'account/library',
			'folder:f1/lesson'
		]);
	});

	it('starts a closed career folded and hidden, until the user shows it', () => {
		const tree = calendarTree({ careers, calendars: [], views: [], otherDeadlines: false });
		const [open, closed] = tree.account.careers;
		expect([open.collapsed, nodeVisibility(open)]).toEqual([false, 'all']);
		expect([closed.collapsed, nodeVisibility(closed)]).toEqual([true, 'none']);
		expect(nodeVisibility(tree.account)).toBe('some');

		const shown = calendarTree({
			careers,
			calendars: [],
			views: [
				{ id: 'career:1', collapsed: false, updatedAt: '' },
				{ id: 'career:1/lesson', visible: true, updatedAt: '' }
			],
			otherDeadlines: false
		});
		expect(shown.account.careers[1].collapsed).toBe(false);
		expect(nodeVisibility(shown.account.careers[1])).toBe('some');
	});

	it('lists "Altre scadenze" only when some deadline belongs to no career', () => {
		const tree = calendarTree({ careers, calendars: [], views: [], otherDeadlines: true });
		expect(tree.account.entries.at(-1)).toMatchObject({ id: 'account/deadline', other: true });
		expect(nodeEntries(tree.account)).toHaveLength(9);
	});

	it('keeps the exam colour, and an external calendar with exam dates says so', () => {
		const tree = calendarTree({
			careers,
			calendars: [{ ...external, include: { lessons: true, exams: true } }],
			views: [
				{ id: 'career:2/exam', colorKey: 'blue', updatedAt: '' },
				{ id: 'career:2/lesson', colorKey: 'teal', updatedAt: '' }
			],
			otherDeadlines: false
		});
		expect(tree.byId.get('career:2/exam')?.colorKey).toBeNull();
		expect(tree.byId.get('career:2/lesson')?.colorKey).toBe('teal');
		expect(tree.byId.get('folder:f1/exam')).toMatchObject({ examDates: true });
	});
});
