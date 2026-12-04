import { isIsoDate, type IsoDate } from './days.ts';

/*
 * The syntax of iCalendar (RFC 5545) files: lines, properties and components, and the date, time
 * and duration values. What the properties mean is up to the caller.
 */

export interface IcsProperty {
	/** Upper case. */
	name: string;
	/** Parameter names in upper case; quotes removed from the values. */
	params: Readonly<Record<string, string>>;
	value: string;
}

export interface IcsComponent {
	/** Upper case: `VEVENT`, `VALARM`. */
	name: string;
	properties: IcsProperty[];
	components: IcsComponent[];
	/** False when the file ended, or an outer component closed, before this one's END line. */
	closed: boolean;
}

const SPACE = 0x20;
const TAB = 0x09;
const CR = 0x0d;
const LF = 0x0a;

/**
 * The file's logical lines: the byte order mark dropped, CRLF or LF line endings, folds joined.
 * Folding works on octets and may split a character, so bytes are joined before decoding them.
 * Each fold drops exactly one space or tab.
 */
export function unfoldLines(input: Uint8Array | string): string[] {
	if (typeof input === 'string') {
		return input
			.replace(/^\uFEFF/, '')
			.replace(/\r?\n[ \t]/g, '')
			.split(/\r?\n/);
	}
	const start = input[0] === 0xef && input[1] === 0xbb && input[2] === 0xbf ? 3 : 0;
	const out = new Uint8Array(input.length - start);
	let length = 0;
	for (let index = start; index < input.length; index++) {
		const byte = input[index];
		if (byte === CR && input[index + 1] === LF && isBlank(input[index + 2])) {
			index += 2;
			continue;
		}
		if (byte === LF && isBlank(input[index + 1])) {
			index += 1;
			continue;
		}
		out[length++] = byte;
	}
	return new TextDecoder().decode(out.subarray(0, length)).split(/\r?\n/);
}

function isBlank(byte: number | undefined): boolean {
	return byte === SPACE || byte === TAB;
}

/**
 * One content line, `NAME;PARAM=value;PARAM="quoted: value":VALUE`; null without a colon. Quoted
 * parameter values may hold `:`, `;` and `,`.
 */
export function parseLine(line: string): IcsProperty | null {
	let index = 0;
	const readName = () => {
		const begin = index;
		while (index < line.length && !';:='.includes(line[index])) index++;
		return line.slice(begin, index).trim().toUpperCase();
	};
	const name = readName();
	const params: Record<string, string> = {};
	while (line[index] === ';') {
		index++;
		const param = readName();
		let value = '';
		if (line[index] === '=') {
			index++;
			const parts: string[] = [];
			for (;;) {
				if (line[index] === '"') {
					const close = line.indexOf('"', index + 1);
					if (close < 0) return null;
					parts.push(line.slice(index + 1, close));
					index = close + 1;
				} else {
					const begin = index;
					while (index < line.length && !';:,'.includes(line[index])) index++;
					parts.push(line.slice(begin, index));
				}
				if (line[index] !== ',') break;
				index++;
			}
			value = parts.join(',');
		}
		if (param && !(param in params)) params[param] = value;
	}
	if (line[index] !== ':' || !name) return null;
	return { name, params, value: line.slice(index + 1) };
}

/**
 * The components of a file, as children of a root with an empty name. An END that closes an outer
 * component also closes the ones still open inside it, which stay `closed: false`.
 */
export function parseComponents(input: Uint8Array | string): IcsComponent {
	const root: IcsComponent = { name: '', properties: [], components: [], closed: false };
	const stack = [root];
	for (const line of unfoldLines(input)) {
		const property = parseLine(line);
		if (!property) continue;
		const current = stack[stack.length - 1];
		if (property.name === 'BEGIN') {
			const component: IcsComponent = {
				name: property.value.trim().toUpperCase(),
				properties: [],
				components: [],
				closed: false
			};
			current.components.push(component);
			stack.push(component);
		} else if (property.name === 'END') {
			const name = property.value.trim().toUpperCase();
			const depth = stack.findLastIndex((component, index) => index > 0 && component.name === name);
			if (depth > 0) {
				stack[depth].closed = true;
				stack.length = depth;
			}
		} else {
			current.properties.push(property);
		}
	}
	return root;
}

/** The first property called `name`. */
export function property(component: IcsComponent, name: string): IcsProperty | undefined {
	return component.properties.find((entry) => entry.name === name);
}

export function properties(component: IcsComponent, name: string): IcsProperty[] {
	return component.properties.filter((entry) => entry.name === name);
}

/**
 * A DATE or DATE-TIME value: a day, an instant in UTC, or a wall-clock time that is either in the
 * zone `tzid` names or floating (`tzid` null), which means local time wherever it is read.
 */
export type IcsDateTime =
	| { kind: 'date'; date: IsoDate }
	| { kind: 'utc'; epochMs: number }
	| { kind: 'local'; date: IsoDate; seconds: number; tzid: string | null };

const DATE = /^(\d{4})(\d{2})(\d{2})$/;
const DATE_TIME = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/i;

/**
 * Parses `value`, a date when it has eight digits or VALUE=DATE says so; `params` gives its TZID.
 * Null when it isn't a real date and time.
 */
export function parseDateTime(
	value: string,
	params: Readonly<Record<string, string>> = {}
): IcsDateTime | null {
	const text = value.trim();
	const date = DATE.exec(text);
	if (date) {
		const iso = `${date[1]}-${date[2]}-${date[3]}`;
		return isIsoDate(iso) ? { kind: 'date', date: iso } : null;
	}
	if (params.VALUE?.toUpperCase() === 'DATE') return null;
	const match = DATE_TIME.exec(text);
	if (!match) return null;
	const iso = `${match[1]}-${match[2]}-${match[3]}`;
	const [hour, minute, second] = [match[4], match[5], match[6]].map(Number);
	if (!isIsoDate(iso) || hour > 23 || minute > 59 || second > 60) return null;
	const seconds = hour * 3600 + minute * 60 + Math.min(second, 59);
	if (match[7]) {
		return { kind: 'utc', epochMs: Date.parse(`${iso}T00:00:00Z`) + seconds * 1000 };
	}
	const tzid = params.TZID?.trim();
	return { kind: 'local', date: iso, seconds, tzid: tzid || null };
}

/** A DURATION: days and weeks follow the calendar, hours, minutes and seconds the clock. */
export interface IcsDuration {
	/** Weeks included. */
	days: number;
	seconds: number;
}

const DURATION = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i;

/** Null when `value` isn't a duration, or names no part at all ("P", "PT"). */
export function parseDuration(value: string): IcsDuration | null {
	const text = value.trim();
	const match = DURATION.exec(text);
	if (!match || /^[+-]?PT?$/i.test(text) || /T$/i.test(text)) return null;
	const [weeks, days, hours, minutes, seconds] = match.slice(2).map((part) => Number(part ?? 0));
	const sign = match[1] === '-' ? -1 : 1;
	return {
		days: sign * (weeks * 7 + days),
		seconds: sign * (hours * 3600 + minutes * 60 + seconds)
	};
}
