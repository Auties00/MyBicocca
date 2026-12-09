/*
 * A calendar shared as a link: what courses it holds and with which split, never who shares it.
 * The canonical JSON below is byte-identical on Android and here (common/fixtures/calendar/
 * calendar-link); the compressed bytes may differ, so only the JSON is compared.
 *
 *   {"f":"mybicocca.calendar","v":1,"n":<name>,"aa":<year>,"cds":<cdsCod>,"inc":"l"|"le",
 *    "c":[[adCod,name,offerYear,courseYear,programCode,stream,exerciseGroup,labGroup,[unitIds]]]}
 *
 * Legacy links (`/cartella#…` and `"f":"mybicocca.folder"`) are accepted on decode.
 * UTF-8, raw DEFLATE, base64url without padding, after `#` so the server never sees it.
 */

export const CALENDAR_LINK_BASE = 'https://web.mybicocca.it/calendario';
const LEGACY_CALENDAR_LINK_BASE = 'https://web.mybicocca.it/cartella';
const ACCEPTED_BASES = [CALENDAR_LINK_BASE, LEGACY_CALENDAR_LINK_BASE];

const FORMAT = 'mybicocca.calendar';
const LEGACY_FORMAT = 'mybicocca.folder';
const VERSION = 1;
export const MAX_COURSES = 60;
const MAX_JSON_BYTES = 16 * 1024;
export const MAX_NAME_LENGTH = 80;

/** One course of a shared calendar. */
export interface CalendarCourse {
	/** `adCod`. */
	adCod: string;
	/** The name the sharer sees, so the opener's preview reads the same. */
	name: string;
	/** `aaOffId` of the edition. */
	offerYear: number;
	/** The year of the degree; 0 when not known. */
	courseYear: number;
	/** `cdsCod` of the course's programme, only when it isn't the calendar's. */
	programCode: string | null;
	stream: string | null;
	exerciseGroup: string | null;
	labGroup: string | null;
	/** The sharer's logistic units (`adLogId`) of a shared course, which lead to its host. */
	unitIds: number[];
}

/** What a link carries: a calendar's definition, the same shape an external calendar keeps. */
export interface SharedCalendar {
	name: string;
	/** The academic year it starts in. */
	academicYear: number;
	/** `cdsCod` of the programme. */
	programCode: string;
	/** Links always carry lessons; exam dates only when the sharer included them. */
	include: { lessons: boolean; exams: boolean };
	courses: CalendarCourse[];
}

export type CalendarLinkError = 'malformed' | 'newer_version' | 'empty';

export type DecodedCalendar =
	{ ok: true; calendar: SharedCalendar } | { ok: false; error: CalendarLinkError };

/** The name as a link carries it: trimmed, at most {@link MAX_NAME_LENGTH} characters. */
export function calendarName(name: string): string {
	return [...name.trim()].slice(0, MAX_NAME_LENGTH).join('').trim();
}

/** The calendar's canonical JSON, byte for byte as both apps write it. */
export function encodeCanonical(calendar: SharedCalendar): string {
	const rows = calendar.courses.slice(0, MAX_COURSES).map((course) => {
		const row: unknown[] = [
			course.adCod,
			course.name,
			course.offerYear,
			course.courseYear,
			course.programCode === calendar.programCode ? null : course.programCode,
			course.stream,
			course.exerciseGroup,
			course.labGroup,
			course.unitIds
		];
		while (row.length > 4) {
			const last = row[row.length - 1];
			if (last !== null && !(Array.isArray(last) && last.length === 0)) break;
			row.pop();
		}
		return row;
	});
	return JSON.stringify({
		f: FORMAT,
		v: VERSION,
		n: calendarName(calendar.name),
		aa: calendar.academicYear,
		cds: calendar.programCode,
		inc: calendar.include.exams ? 'le' : 'l',
		c: rows
	});
}

const isInteger = (value: unknown): value is number => Number.isInteger(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isOptionalText = (value: unknown): value is string | null | undefined =>
	value === undefined || value === null || typeof value === 'string';

function course(row: unknown): CalendarCourse | null {
	if (!Array.isArray(row) || row.length < 4 || row.length > 9) return null;
	const [adCod, name, offerYear, courseYear, programCode, stream, exerciseGroup, labGroup, units] =
		row as unknown[];
	if (!isText(adCod) || adCod.trim() === '' || !isText(name)) return null;
	if (!isInteger(offerYear) || !isInteger(courseYear)) return null;
	if (![programCode, stream, exerciseGroup, labGroup].every(isOptionalText)) return null;
	const unitIds = units ?? [];
	if (!Array.isArray(unitIds) || !unitIds.every(isInteger)) return null;
	return {
		adCod,
		name,
		offerYear,
		courseYear,
		programCode: (programCode as string | null | undefined) ?? null,
		stream: (stream as string | null | undefined) ?? null,
		exerciseGroup: (exerciseGroup as string | null | undefined) ?? null,
		labGroup: (labGroup as string | null | undefined) ?? null,
		unitIds
	};
}

/** The calendar in canonical JSON, or why it can't be read. */
export function decodeCanonical(text: string): DecodedCalendar {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return { ok: false, error: 'malformed' };
	}
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return { ok: false, error: 'malformed' };
	}
	const object = value as Record<string, unknown>;
	if ((object.f !== FORMAT && object.f !== LEGACY_FORMAT) || !isInteger(object.v)) {
		return { ok: false, error: 'malformed' };
	}
	if (object.v > VERSION) return { ok: false, error: 'newer_version' };
	if (object.v !== VERSION) return { ok: false, error: 'malformed' };
	const { n, aa, cds, inc, c } = object;
	if (!isText(n) || !isInteger(aa) || !isText(cds) || (inc !== 'l' && inc !== 'le')) {
		return { ok: false, error: 'malformed' };
	}
	if (!Array.isArray(c) || c.length > MAX_COURSES) return { ok: false, error: 'malformed' };
	if (c.length === 0) return { ok: false, error: 'empty' };
	const courses: CalendarCourse[] = [];
	for (const row of c) {
		const parsed = course(row);
		if (parsed === null) return { ok: false, error: 'malformed' };
		courses.push(parsed);
	}
	return {
		ok: true,
		calendar: {
			name: calendarName(n),
			academicYear: aa,
			programCode: cds,
			include: { lessons: true, exams: inc === 'le' },
			courses
		}
	};
}

function toBase64Url(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array | null {
	if (!/^[A-Za-z0-9_-]*={0,2}$/.test(text)) return null;
	const plain = text.replace(/=+$/, '').replaceAll('-', '+').replaceAll('_', '/');
	if (plain.length % 4 === 1) return null;
	try {
		const binary = atob(plain + '='.repeat((4 - (plain.length % 4)) % 4));
		return Uint8Array.from(binary, (char) => char.charCodeAt(0));
	} catch {
		return null;
	}
}

async function collect(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array> {
	const reader = stream.getReader();
	const chunks: Uint8Array[] = [];
	let length = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		length += value.length;
		if (length > limit) {
			await reader.cancel();
			throw new RangeError('Too large');
		}
		chunks.push(value);
	}
	const out = new Uint8Array(length);
	let offset = 0;
	for (const chunk of chunks) {
		out.set(chunk, offset);
		offset += chunk.length;
	}
	return out;
}

function piped(bytes: Uint8Array, transform: CompressionStream | DecompressionStream) {
	const source = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream();
	return source.pipeThrough(transform as ReadableWritablePair<Uint8Array, Uint8Array>);
}

/** The link that opens `calendar`. */
export async function encodeCalendarLink(calendar: SharedCalendar): Promise<string> {
	const json = new TextEncoder().encode(encodeCanonical(calendar));
	const compressed = await collect(
		piped(json, new CompressionStream('deflate-raw')),
		Number.POSITIVE_INFINITY
	);
	return `${CALENDAR_LINK_BASE}#${toBase64Url(compressed)}`;
}

/** The fragment of a calendar link, or of a link pasted with spaces or line breaks around it. */
export function linkFragment(link: string): string | null {
	const trimmed = link.trim();
	const hash = trimmed.indexOf('#');
	if (hash < 0) return null;
	const base = trimmed.slice(0, hash).replace(/\/+$/, '').toLowerCase();
	if (!ACCEPTED_BASES.includes(base)) return null;
	const fragment = trimmed.slice(hash + 1).replace(/\s+/g, '');
	return fragment === '' ? null : fragment;
}

/** The calendar a link's fragment carries. */
export async function decodeCalendarFragment(fragment: string): Promise<DecodedCalendar> {
	const bytes = fromBase64Url(fragment);
	if (bytes === null || bytes.length === 0) return { ok: false, error: 'malformed' };
	let json: Uint8Array;
	try {
		json = await collect(piped(bytes, new DecompressionStream('deflate-raw')), MAX_JSON_BYTES);
	} catch {
		return { ok: false, error: 'malformed' };
	}
	let text: string;
	try {
		text = new TextDecoder('utf-8', { fatal: true }).decode(json);
	} catch {
		return { ok: false, error: 'malformed' };
	}
	return decodeCanonical(text);
}

/** The calendar a whole link carries. */
export async function decodeCalendarLink(link: string): Promise<DecodedCalendar> {
	const fragment = linkFragment(link);
	return fragment === null ? { ok: false, error: 'malformed' } : decodeCalendarFragment(fragment);
}
