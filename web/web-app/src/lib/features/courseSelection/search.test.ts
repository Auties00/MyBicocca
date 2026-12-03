import { describe, expect, it } from 'vitest';
import { foundCourses, searchPattern, type WireFoundRow } from './search.ts';

const row = (
	code: string | null,
	name: string,
	programme: [string, string],
	period = 'S1'
): WireFoundRow => ({
	physicalTeachingActivityKey: {
		activityCode: code,
		activityDescription: name,
		courseOfStudyCode: programme[0],
		courseOfStudyDescription: programme[1]
	},
	partitionKey: {
		academicYearOfferId: 2026,
		activityLogId: 1,
		domicilePartialCode: 'N0',
		domicilePartialDescription: null,
		invoicePartialCode: 'N0',
		partialCode: period
	}
});

const STATISTICS: [string, string] = ['E4104B', 'STATISTICA E GESTIONE DELLE INFORMAZIONI'];
const ECONOMICS: [string, string] = ['E4103B', 'SCIENZE STATISTICHE ED ECONOMICHE'];

describe('searchPattern', () => {
	it('asks for the words in capitals, in their order, anything between', () => {
		expect(searchPattern('basi dati')).toBe('*BASI*DATI*');
		expect(searchPattern('  Attività  formative ')).toBe('*ATTIVITÀ*FORMATIVE*');
	});

	it("leaves the student's own wildcards out", () => {
		expect(searchPattern('*diritto*')).toBe('*DIRITTO*');
		expect(searchPattern('dir%to')).toBe('*DIR*TO*');
	});

	it('waits for three letters', () => {
		expect(searchPattern('')).toBeUndefined();
		expect(searchPattern('ba')).toBeUndefined();
		expect(searchPattern('a b')).toBeUndefined();
		expect(searchPattern('***')).toBeUndefined();
		expect(searchPattern('bas')).toBe('*BAS*');
	});
});

describe('foundCourses', () => {
	it('lists each course once, with every period it is taught in', () => {
		expect(
			foundCourses(
				[
					row('E4104B012', 'BASI DI DATI', STATISTICS, 'S2'),
					row('E4104B012', 'BASI DI DATI', STATISTICS, 'S1'),
					row('E4104B012', 'BASI DI DATI', STATISTICS, 'S1')
				],
				2026,
				new Set()
			)
		).toEqual([
			{
				code: 'E4104B012',
				name: 'BASI DI DATI',
				year: 2026,
				programCode: 'E4104B',
				programName: 'STATISTICA E GESTIONE DELLE INFORMAZIONI',
				periods: ['S1', 'S2']
			}
		]);
	});

	it('leaves out the courses already listed and the rows that name none', () => {
		const found = foundCourses(
			[
				row('E3101Q115', 'COMPLEMENTI DI BASI DI DATI', ['E3101Q', 'INFORMATICA']),
				row(null, 'BASI DI DATI', STATISTICS),
				{ physicalTeachingActivityKey: null, partitionKey: null },
				row('E4103B012', 'BASI DI DATI', ECONOMICS)
			],
			2026,
			new Set(['E3101Q115'])
		);
		expect(found.map(({ code }) => code)).toEqual(['E4103B012']);
	});

	it('orders by name, then by programme', () => {
		const found = foundCourses(
			[
				row('E4104B012', 'BASI DI DATI', STATISTICS),
				row('E4103B012', 'BASI DI DATI', ECONOMICS),
				row('E4104B001', 'ANALISI MATEMATICA', STATISTICS)
			],
			2026,
			new Set()
		);
		expect(found.map(({ code }) => code)).toEqual(['E4104B001', 'E4103B012', 'E4104B012']);
	});
});
