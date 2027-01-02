import { esse3Date } from '#lib/data/esse3/dates.ts';
import { toDate } from '#lib/format/dates.ts';

/** An Esse3 date as a local midnight; null when blank or unreadable. */
export function day(text: string | null | undefined): Date | null {
	const date = esse3Date(text);
	return date === null ? null : toDate(date);
}

export function nonBlank(text: string | null | undefined): string | null {
	const value = text?.trim();
	return value === undefined || value === '' ? null : value;
}

/** Ascending, with the missing values last in their original order. */
export function ascending<T extends Date | number>(a: T | null, b: T | null): number {
	if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
	return Number(a) - Number(b);
}

/** Descending, with the missing values last in their original order. */
export function descending<T extends Date | number>(a: T | null, b: T | null): number {
	if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
	return Number(b) - Number(a);
}
