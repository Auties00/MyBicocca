import type { WireLogisticsRow } from './editions.ts';

/*
 * The search for courses of other degree programmes, over Esse3's public logistics of one
 * academic year: `GET /logistica?aaOffId=&adDes=`.
 */

/** Fewer letters than this match half the university. */
export const MIN_SEARCH_LETTERS = 3;

/**
 * What to send as `adDes` to find the courses whose name holds the words of `text`, in their
 * order; undefined while `text` is too short to search. Esse3 matches `adDes` whole unless it
 * holds a `*`, which then stands for any text, and it tells capitals from small letters: course
 * names are stored in capitals, so "basi dati" becomes `*BASI*DATI*` and finds "BASI DI DATI".
 */
export function searchPattern(text: string): string | undefined {
	const words = text
		.toLocaleUpperCase('it-IT')
		.split(/[\s*%]+/)
		.filter((word) => word !== '');
	if (words.join('').length < MIN_SEARCH_LETTERS) return undefined;
	return `*${words.join('*')}*`;
}

/** A course a search found, as its edition of one academic year is offered. */
export interface FoundCourse {
	/** `adCod`. */
	code: string;
	/** `adDes`. */
	name: string;
	/** `aaOffId` searched. */
	year: number;
	/** `cdsCod` of the programme that offers it. */
	programCode: string | null;
	/** `cdsDes`. */
	programName: string | null;
	/** `partCod` of each period it is taught in (`S1`, `S2`, `A1`…), each once. */
	periods: string[];
}

/** A logistics row with the names a search result shows. */
export interface WireFoundRow extends Pick<WireLogisticsRow, 'partitionKey'> {
	physicalTeachingActivityKey: {
		activityCode: string | null;
		activityDescription: string | null;
		courseOfStudyCode: string | null;
		courseOfStudyDescription: string | null;
	} | null;
}

/**
 * The courses among the rows of a search, one per `adCod` (a row comes for every partition and
 * period), without those already listed, by name and then by programme.
 *
 * @param listed The `adCod`s of the courses the student already has in the list.
 */
export function foundCourses(
	rows: readonly WireFoundRow[],
	year: number,
	listed: ReadonlySet<string>
): FoundCourse[] {
	const found = new Map<string, FoundCourse>();
	for (const { physicalTeachingActivityKey: key, partitionKey } of rows) {
		const code = key?.activityCode?.trim() ?? '';
		if (key === null || code === '' || listed.has(code)) continue;
		let course = found.get(code);
		if (course === undefined) {
			course = {
				code,
				name: key.activityDescription?.trim() || code,
				year,
				programCode: key.courseOfStudyCode?.trim() || null,
				programName: key.courseOfStudyDescription?.trim() || null,
				periods: []
			};
			found.set(code, course);
		}
		const period = partitionKey?.partialCode ?? '';
		if (period !== '' && !course.periods.includes(period)) course.periods.push(period);
	}
	return [...found.values()]
		.map((course) => ({ ...course, periods: [...course.periods].sort() }))
		.sort(
			(a, b) =>
				a.name.localeCompare(b.name, 'it') ||
				(a.programName ?? '').localeCompare(b.programName ?? '', 'it') ||
				a.code.localeCompare(b.code, 'en')
		);
}
