import type { IsoDate } from './days.ts';

/*
 * The text layer of iCalendar (RFC 5545) files, shared by the writers in ics.ts and the reader in
 * icsParse.ts.
 */

/** TEXT values: backslash, semicolon, comma and line breaks (CRLF, CR or LF) escaped. */
export function escapeText(value: string): string {
	return value.replace(/[\\;,]/g, (char) => `\\${char}`).replace(/\r\n?|\n/g, '\\n');
}

/** The inverse of {@link escapeText}; an unknown escape keeps the escaped character. */
export function unescapeText(value: string): string {
	return value.replace(/\\(.)/gs, (_, char: string) =>
		char === 'n' || char === 'N' ? '\n' : char
	);
}

const encoder = new TextEncoder();

/**
 * Folds a line longer than 75 octets, continuing it after a space. Characters are never split, so
 * every piece stays valid UTF-8.
 */
export function foldLine(line: string): string {
	const parts: string[] = [];
	let current = '';
	let size = 0;
	for (const char of line) {
		const limit = parts.length === 0 ? 75 : 74;
		const width = encoder.encode(char).length;
		if (size + width > limit) {
			parts.push(current);
			current = char;
			size = width;
		} else {
			current += char;
			size += width;
		}
	}
	parts.push(current);
	return parts.join('\r\n ');
}

/** A whole file: every line folded, each ending in CRLF. */
export function joinLines(lines: readonly string[]): string {
	return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

const pad = (value: number, width = 2) => String(value).padStart(width, '0');

/** `20261103T130000Z`: an instant in UTC, to the second. */
export function utcStamp(epochMs: number): string {
	return new Date(epochMs)
		.toISOString()
		.replace(/[-:]/g, '')
		.replace(/\.\d{3}/, '');
}

/** `20261103`. */
export function compactDate(date: IsoDate): string {
	return date.replaceAll('-', '');
}

/** `20261103T143000`: a wall-clock time, `minutes` past midnight of `date`. */
export function compactDateTime(date: IsoDate, minutes: number): string {
	return `${compactDate(date)}T${pad(Math.floor(minutes / 60))}${pad(minutes % 60)}00`;
}
