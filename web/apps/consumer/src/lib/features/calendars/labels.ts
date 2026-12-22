import { academicYearLabel } from '#lib/data/academicYear.ts';
import { sourceName } from '#lib/features/calendar/format.ts';
import { italianTitleCase } from '#lib/format/names.ts';
import { m } from '#lib/paraglide/messages.js';
import type { CalendarEntry, CalendarGroupNode } from './tree.ts';

/** "Lezioni", "Esami", "Date d'esame", "Altre scadenze": a feed as the calendar list names it. */
export function entryName(entry: Pick<CalendarEntry, 'source' | 'other' | 'examDates'>): string {
	if (entry.other) return m.calendars_other_deadlines();
	if (entry.examDates) return m.calendars_exam_dates();
	return sourceName(entry.source);
}

/** A programme's name as Esse3 writes it ("STATISTICA E DATA SCIENCE"), in title case. */
export function programmeTitle(name: string): string {
	return /\p{Ll}/u.test(name) ? name : italianTitleCase(name);
}

/** The group's name: the account's holder, a career's short name, or the external calendar's own. */
export function groupName(node: CalendarGroupNode, accountName: string): string {
	switch (node.kind) {
		case 'account':
			return accountName;
		case 'career':
			return node.label;
		default:
			return node.calendar.name;
	}
}

/** What kind of calendar group it is, as a tag beside its name: "account", "da link", "altro corso". */
export function groupTag(node: CalendarGroupNode): string | null {
	switch (node.kind) {
		case 'account':
			return m.calendars_tag_account();
		case 'imported':
			return m.calendars_tag_imported();
		case 'programme':
			return m.calendars_tag_programme();
		default:
			return null;
	}
}

/** Under an external calendar: its programme and year, "Statistica · 2026/27". */
export function groupSubtitle(node: CalendarGroupNode): string | null {
	if (node.kind !== 'programme' && node.kind !== 'imported') return null;
	const programme = node.calendar.programName
		? programmeTitle(node.calendar.programName)
		: node.calendar.programCode;
	return `${programme} · ${academicYearLabel(node.calendar.academicYear)}`;
}
