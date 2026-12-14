import { describe, expect, it } from 'vitest';
import { fixtureJson, fixtureText } from '#lib/testing/fixtures.ts';
import { listingUrl, parseDepartments, parseListing } from './publicExams.ts';

const DIR = 'esse3-public/';

describe('the public exam page, on the shared fixtures', () => {
	it('reads the departments', () => {
		expect({ departments: parseDepartments(fixtureText(`${DIR}departments.html`)) }).toEqual(
			fixtureJson(`${DIR}departments.json`)
		);
	});

	it.each(['E3101Q', 'E4102B'])('reads the programmes and exams of %s', (programme) => {
		expect(parseListing(fixtureText(`${DIR}listing-${programme}.html`))).toEqual(
			fixtureJson(`${DIR}listing-${programme}.json`)
		);
	});

	it('reads a page without the table as no exams', () => {
		expect(parseListing('<html><body>Nessun appello</body></html>')).toEqual({
			programmes: [],
			exams: []
		});
	});
});

describe('listingUrl', () => {
	it('asks for every course and teacher of a programme', () => {
		expect(listingUrl(10033, 10161)).toBe(
			'https://s3w.si.unimib.it/Guide/PaginaListaAppelli.do?FAC_ID=10033&CDS_ID=10161&AD_ID=X&DOCENTE_ID=X&DATA_ESA=&form_id_form1=form1&actionBar1=Cerca'
		);
	});
});
