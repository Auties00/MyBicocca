import { describe, expect, it } from 'vitest';
import { manageSubtitle, sameSelection } from './manage.ts';

describe('sameSelection', () => {
	it('ignores the order of the courses', () => {
		expect(
			sameSelection(
				[{ adCod: 'A' }, { adCod: 'B', stream: 'T1' }],
				[{ adCod: 'B', stream: 'T1' }, { adCod: 'A' }]
			)
		).toBe(true);
	});

	it('tells a course added, removed or swapped', () => {
		expect(sameSelection([{ adCod: 'A' }], [{ adCod: 'A' }, { adCod: 'B' }])).toBe(false);
		expect(sameSelection([{ adCod: 'A' }, { adCod: 'B' }], [{ adCod: 'A' }])).toBe(false);
		expect(sameSelection([{ adCod: 'A' }], [{ adCod: 'B' }])).toBe(false);
	});

	it('tells a split chosen, changed or dropped', () => {
		const chosen = [{ adCod: 'A', stream: 'T1', exerciseGroup: 'T1GEA', labGroup: 'LA' }];
		expect(sameSelection(chosen, [{ ...chosen[0] }])).toBe(true);
		expect(sameSelection(chosen, [{ ...chosen[0], stream: 'T2' }])).toBe(false);
		expect(sameSelection(chosen, [{ ...chosen[0], exerciseGroup: 'T1GEB' }])).toBe(false);
		expect(sameSelection(chosen, [{ ...chosen[0], labGroup: undefined }])).toBe(false);
		expect(sameSelection([{ adCod: 'A' }], [{ adCod: 'A', stream: undefined }])).toBe(true);
	});

	it('tells a course of another programme added again from another edition', () => {
		const added = { name: 'ETICA', offerYear: 2025, programCode: 'E2001R', programName: null };
		const course = { adCod: 'A', added };
		expect(sameSelection([course], [{ adCod: 'A', added: { ...added } }])).toBe(true);
		expect(sameSelection([course], [{ adCod: 'A', added: { ...added, offerYear: 2026 } }])).toBe(
			false
		);
		expect(sameSelection([course], [{ adCod: 'A' }])).toBe(false);
	});

	it('holds for two empty selections', () => {
		expect(sameSelection([], [])).toBe(true);
	});
});

describe('manageSubtitle', () => {
	it('names the career alone until the courses are in', () => {
		expect(manageSubtitle('Informatica', undefined)).toBe('Informatica');
	});

	it('adds how many courses are checked', () => {
		expect(manageSubtitle('Informatica', 5)).toBe('Informatica · 5 corsi selezionati');
		expect(manageSubtitle('Informatica', 1)).toBe('Informatica · 1 corso selezionato');
		expect(manageSubtitle('Informatica', 0)).toBe('Informatica · 0 corsi selezionati');
	});

	it('does without a career', () => {
		expect(manageSubtitle(undefined, 2)).toBe('2 corsi selezionati');
		expect(manageSubtitle(undefined, undefined)).toBe('');
	});
});
