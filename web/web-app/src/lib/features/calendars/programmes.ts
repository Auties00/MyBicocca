import { publicKey } from '#lib/data/keys.ts';
import { policies, type QueryOptions } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { everyPage, PAGE } from '#lib/features/courseSelection/requests.ts';
import { toIsoDate } from '#lib/format/days.ts';
import {
	listingUrl,
	parseDepartments,
	parseListing,
	PUBLIC_EXAMS_URL,
	type PublicExam,
	type PublicListing,
	type PublicOption
} from './publicExams.ts';

/*
 * What anyone can read of the university's programmes, without an account: the public offer
 * (Esse3's offerta-service) and the public list of upcoming exams. Both are the same for every
 * student, so they are kept under public keys.
 */

/** A degree programme offered in an academic year. */
export interface Programme {
	/** `cdsOffId`, the `cdsId` the exam page takes. */
	id: number;
	/** `cdsCod`. */
	code: string;
	/** `cdsDes`, as Esse3 writes it (capitals). */
	name: string;
	/** `dipCod` of the department that runs it. */
	departmentCode: string | null;
	/** `tipoCorsoCod`: L2, LM, LM5… */
	courseType: string | null;
	/** The academic year of the offer. */
	year: number;
}

/** The degree types the calendar has timetables for: first-cycle, master and single-cycle degrees. */
const DEGREES = /^(L\d?|LM\d?|LMCU)$/;

/** The years of the degree of each type: what a new folder offers to pick from. */
export function degreeYears(courseType: string | null): number {
	switch (courseType?.toUpperCase()) {
		case 'LM':
			return 2;
		case 'LM5':
			return 5;
		case 'LM6':
		case 'LMCU':
			return 6;
		default:
			return 3;
	}
}

/** Offers change little within a year: asked again after a day. */
const OFFER = policies.shared(24 * 60);
/** Departments and exams are asked once a day, with the day in their key. */
const DAILY = policies.shared(24 * 60);

function programmeOf(row: {
	courseOfStudyOfferId: number;
	courseOfStudyCode: string | null;
	courseOfStudyDescription: string | null;
	departmentCode: string | null;
	courseTypeCode: string | null;
	academicYearOfferId: number;
}): Programme | null {
	if (row.courseOfStudyCode === null || row.courseOfStudyOfferId <= 0) return null;
	return {
		id: row.courseOfStudyOfferId,
		code: row.courseOfStudyCode,
		name: row.courseOfStudyDescription ?? row.courseOfStudyCode,
		departmentCode: row.departmentCode,
		courseType: row.courseTypeCode,
		year: row.academicYearOfferId
	};
}

/** Every degree programme offered in `year`, by name. */
export function programmesQuery(scope: SessionScope, year: number): QueryOptions<Programme[]> {
	return {
		key: publicKey('calendar', 'programmes', year),
		load: async () => {
			const rows = await everyPage((start) =>
				scope.api.esse3Public.offer.getOffers({ academicYearOfferId: year, start, limit: PAGE })
			);
			const byCode = new Map<string, Programme>();
			for (const row of rows) {
				const programme = programmeOf(row);
				if (programme === null || !DEGREES.test(programme.courseType ?? '')) continue;
				byCode.set(programme.code, programme);
			}
			return [...byCode.values()].sort(
				(a, b) => a.name.localeCompare(b.name, 'it') || a.code.localeCompare(b.code)
			);
		},
		policy: { ...OFFER, staleWhen: (list) => list.length === 0 }
	};
}

/** The programme `code` as offered in `year`; null when it isn't offered then. */
export function programmeQuery(
	scope: SessionScope,
	year: number,
	code: string
): QueryOptions<Programme | null> {
	return {
		key: publicKey('calendar', 'programme', year, code),
		load: async () => {
			const rows = await scope.api.esse3Public.offer.getOffers({
				academicYearOfferId: year,
				courseOfStudyCode: code
			});
			return rows.map(programmeOf).find((programme) => programme?.code === code) ?? null;
		},
		policy: OFFER
	};
}

async function page(scope: SessionScope, url: string): Promise<string> {
	const response = await scope.api.esse3Pages(url);
	if (!response.ok) throw new Error(`Esse3 page answered ${response.status}`);
	return response.text();
}

/** The departments of the exam page, whose ids its programme lists take. */
export function departmentsQuery(scope: SessionScope, day: string): QueryOptions<PublicOption[]> {
	return {
		key: publicKey('calendar', 'examDepartments', day),
		load: async () => parseDepartments(await page(scope, PUBLIC_EXAMS_URL)),
		policy: { ...DAILY, staleWhen: (list) => list.length === 0 }
	};
}

/** The upcoming exams of a programme, as the public page lists them on `day`. */
export function listingQuery(
	scope: SessionScope,
	departmentId: number,
	programmeId: number,
	day: string
): QueryOptions<PublicListing> {
	return {
		key: publicKey('calendar', 'examListing', programmeId, day),
		load: async () => parseListing(await page(scope, listingUrl(departmentId, programmeId))),
		policy: DAILY
	};
}

/** Today, Rome's: the day public answers are kept for. */
export function publicDay(now = new Date()): string {
	return toIsoDate(now);
}

/**
 * The upcoming exams of programme `code`: its offer gives the department, the department the
 * page's id. Empty when the programme isn't offered in `year` or its department isn't listed.
 */
export async function programmeExams(
	scope: SessionScope,
	year: number,
	code: string,
	fetch: <T>(options: QueryOptions<T>) => Promise<T>
): Promise<PublicExam[]> {
	const programme = await fetch(programmeQuery(scope, year, code));
	if (programme === null || programme.departmentCode === null) return [];
	const day = publicDay();
	const departments = await fetch(departmentsQuery(scope, day));
	const department = departments.find((item) => item.code === programme.departmentCode);
	if (department === undefined) return [];
	return (await fetch(listingQuery(scope, department.id, programme.id, day))).exams;
}
