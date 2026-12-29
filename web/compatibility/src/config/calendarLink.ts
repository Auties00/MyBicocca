// A shared calendar's link, made as the app makes one (its lib/features/calendars/link.ts): the
// calendar's canonical JSON, UTF-8, raw DEFLATE, base64url without padding, after `#`. The canonical
// JSON is byte-identical on every platform (common/fixtures/calendar/calendar-link); the compressed
// bytes may differ, and the app takes any raw DEFLATE (DecompressionStream('deflate-raw'), or fflate
// where the browser has none: Chrome before 103, Safari before 16.4).
import { deflateRawSync } from 'node:zlib';

export interface LinkedCourse {
	adCod: string;
	name: string;
	offerYear: number;
	courseYear: number;
	programCode?: string | null;
	stream?: string | null;
	exerciseGroup?: string | null;
	labGroup?: string | null;
	unitIds?: number[];
}

export interface LinkedCalendar {
	name: string;
	academicYear: number;
	programCode: string;
	exams: boolean;
	courses: LinkedCourse[];
}

/**
 * The calendar's canonical JSON (the app's `encodeCanonical`): trailing empty fields dropped from each
 * row, a course's programme only when it is not the calendar's. `legacy`: the older format name the
 * `/cartella#…` links carried.
 */
export function canonical(calendar: LinkedCalendar, legacy = false): string {
	const rows = calendar.courses.map((course) => {
		const row: unknown[] = [
			course.adCod,
			course.name,
			course.offerYear,
			course.courseYear,
			course.programCode === calendar.programCode ? null : (course.programCode ?? null),
			course.stream ?? null,
			course.exerciseGroup ?? null,
			course.labGroup ?? null,
			course.unitIds ?? []
		];
		while (row.length > 4) {
			const last = row[row.length - 1];
			if (last !== null && !(Array.isArray(last) && last.length === 0)) break;
			row.pop();
		}
		return row;
	});
	return JSON.stringify({
		f: legacy ? 'mybicocca.folder' : 'mybicocca.calendar',
		v: 1,
		n: calendar.name,
		aa: calendar.academicYear,
		cds: calendar.programCode,
		inc: calendar.exams ? 'le' : 'l',
		c: rows
	});
}

/** The fragment that carries `calendar`, what follows `#` in its link. */
export function calendarFragment(calendar: LinkedCalendar, legacy = false): string {
	return deflateRawSync(Buffer.from(canonical(calendar, legacy), 'utf8')).toString('base64url');
}
