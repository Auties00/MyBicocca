import type { IsoDate } from '#lib/format/days.ts';

/*
 * Esse3's public list of upcoming exams (`/Guide/PaginaListaAppelli.do`), which needs no account
 * and lists any programme's exams with their real keys. The REST API refuses exams of courses
 * outside the student's own, so folders of other programmes read their dates here. The parser
 * gives exactly the values of common/fixtures/esse3-public, which Android's parser gives too.
 */

export const PUBLIC_EXAMS_URL = 'https://s3w.si.unimib.it/Guide/PaginaListaAppelli.do';

/** An option of the page's department or programme list. */
export interface PublicOption {
	/** `FAC_ID` or `CDS_ID`. */
	id: number;
	/** The department's `dipCod`, or the programme's `cdsCod`. */
	code: string;
	name: string;
}

/** One sitting of an exam, as the page lists it. Exams kept for a few students are left out. */
export interface PublicExam {
	/** `adCod`; match folder courses by it, since `cdsId` may be another programme's. */
	code: string;
	name: string;
	enrolFrom: IsoDate;
	enrolTo: IsoDate;
	date: IsoDate;
	/** `HH:mm`; null when the page gives none. */
	time: string | null;
	/** "Scritto", "Orale", "Scritto e orale". */
	type: string | null;
	teachers: string[];
	/** Students enrolled so far; null when the page shows none. */
	enrolled: number | null;
	adId: number;
	cdsId: number;
	appId: number;
	appLogId: number;
}

export interface PublicListing {
	programmes: PublicOption[];
	exams: PublicExam[];
}

/* HTML 4's Latin-1 entities, U+00A0 to U+00FF in order, then the few others the page may use. */
const LATIN1 =
	'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml';
const ENTITIES = new Map<string, string>([
	...LATIN1.split(' ').map((name, index) => [name, String.fromCharCode(0xa0 + index)] as const),
	['amp', '&'],
	['lt', '<'],
	['gt', '>'],
	['quot', '"'],
	['apos', "'"],
	['euro', '€'],
	['lsquo', '‘'],
	['rsquo', '’'],
	['ldquo', '“'],
	['rdquo', '”'],
	['ndash', '–'],
	['mdash', '—'],
	['hellip', '…']
]);

function unescape(text: string): string {
	return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (whole, name: string) => {
		if (name[0] === '#') {
			const code =
				name[1] === 'x' || name[1] === 'X'
					? Number.parseInt(name.slice(2), 16)
					: Number.parseInt(name.slice(1), 10);
			return Number.isFinite(code) && code > 0 && code <= 0x10ffff
				? String.fromCodePoint(code)
				: whole;
		}
		return ENTITIES.get(name) ?? whole;
	});
}

/** The text of an HTML fragment: tags dropped, entities read, spaces collapsed. */
function clean(html: string): string {
	return unescape(html.replace(/<[^>]+>/g, ' '))
		.replaceAll('​', '')
		.replaceAll(' ', ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/** `dd/MM/yyyy` as an ISO day. */
function isoDay(text: string): IsoDate | null {
	const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
	return match ? `${match[3]}-${match[2]}-${match[1]}` : null;
}

function options(html: string, selectId: string): PublicOption[] {
	const select = new RegExp(`<select id="${selectId}"[\\s\\S]*?</select>`).exec(html);
	if (!select) return [];
	const out: PublicOption[] = [];
	for (const [, value, title] of select[0].matchAll(/<option value="(\d+)" title="([^"]*)"/g)) {
		const labelled = /^\[(\w+)\]\s*(.*)$/u.exec(clean(title));
		if (!labelled) continue;
		out.push({
			id: Number(value),
			code: labelled[1],
			name: labelled[2].replace(/\s*\(DIP\)$/, '').trim()
		});
	}
	return out;
}

/** The departments of the page opened without a query: the `FAC_ID` each programme needs. */
export function parseDepartments(html: string): PublicOption[] {
	return options(html, 'FAC_ID');
}

const KEYS = /ad_id=(\d+)&amp;cds_id=(\d+)&amp;app_id=(\d+)&amp;app_log_id=(\d+)/;

function exams(html: string): PublicExam[] {
	const opening = /<table[^>]*\bid="[^"]*Appelli"[^>]*>/.exec(html);
	if (!opening) return [];
	const end = html.indexOf('</table>', opening.index);
	const table = html.slice(opening.index, end < 0 ? undefined : end);
	const out: PublicExam[] = [];
	let course: Pick<PublicExam, 'code' | 'name' | 'enrolFrom' | 'enrolTo'> | null = null;
	for (const [row] of table.matchAll(/<tr[\s>][\s\S]*?<\/tr>/g)) {
		if (row.includes('table-order')) continue;
		const cells = [...row.matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/g)].map((match) => match[2]);
		if (cells.length === 0) continue;
		let rest = cells;
		/* A row with every column starts a course; a shorter one is another sitting of it. */
		if (cells.length >= 6) {
			const labelled = /^\[(\w+)\]\s*(.*)$/u.exec(clean(cells[0]));
			const [from, to] = clean(cells[1])
				.split(' - ')
				.map((part) => isoDay(part));
			course =
				labelled && from && to
					? { code: labelled[1], name: labelled[2], enrolFrom: from, enrolTo: to }
					: null;
			rest = cells.slice(2);
		}
		if (course === null || rest.length < 4) continue;
		const [when, kind, teachers] = rest;
		const keys = KEYS.exec(when);
		const [day, ...time] = clean(when).split(' - ');
		const date = isoDay(day);
		if (!keys || !date) continue;
		const enrolled = clean(rest[rest.length - 1]);
		out.push({
			...course,
			date,
			time: time.join(' - ') || null,
			type: clean(kind) || null,
			teachers: [...teachers.matchAll(/<value>([\s\S]*?)<\/value>/g)].map((match) =>
				clean(match[1])
			),
			enrolled: /^\d+$/.test(enrolled) ? Number(enrolled) : null,
			adId: Number(keys[1]),
			cdsId: Number(keys[2]),
			appId: Number(keys[3]),
			appLogId: Number(keys[4])
		});
	}
	return out;
}

/** A programme's page: the programmes of its department, and its upcoming exams. */
export function parseListing(html: string): PublicListing {
	return { programmes: options(html, 'CDS_ID'), exams: exams(html) };
}

/** The address of a programme's exams, with the department the page wants alongside. */
export function listingUrl(departmentId: number, programmeId: number): string {
	const query = new URLSearchParams({
		FAC_ID: String(departmentId),
		CDS_ID: String(programmeId),
		AD_ID: 'X',
		DOCENTE_ID: 'X',
		DATA_ESA: '',
		form_id_form1: 'form1',
		actionBar1: 'Cerca'
	});
	return `${PUBLIC_EXAMS_URL}?${query}`;
}
