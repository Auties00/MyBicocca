import type { Career } from '#lib/data/account.ts';
import { careerShortLabels, isOpenCareer, orderedCareers } from '#lib/data/careers.ts';
import {
	sourceSwatches,
	type CalendarColors,
	type Swatch
} from '#lib/features/calendar/palette.ts';
import { colorKeySwatch, type ColorKey } from './colors.ts';
import {
	ACCOUNT_CALENDAR,
	careerCalendarId,
	entryId,
	externalCalendarId,
	type ExternalCalendar,
	type SystemSource,
	type ViewSettings
} from './model.ts';

/*
 * The calendar groups as the Calendari list shows them, with each feed's visibility and colour:
 * the account group with a sub-group per career and the account's own feeds, then the external
 * calendars the user follows or imported. The calendar shows every visible feed at once, in this
 * order.
 */

/** One feed of a calendar group, as the list shows it. */
export interface CalendarEntry {
	id: string;
	groupId: string;
	source: SystemSource;
	visible: boolean;
	colorKey: ColorKey | null;
	/** Exams keep the exam colour; the other feeds take any. */
	recolorable: boolean;
	/** "Altre scadenze": the account's deadlines of no career. */
	other: boolean;
	/** "Date d'esame": a programme's public exams, not bookings. */
	examDates: boolean;
	/** Shown until the user hides it: every feed but a closed career's. */
	shownByDefault: boolean;
}

interface NodeBase {
	id: string;
	entries: CalendarEntry[];
	collapsed: boolean;
}

export type CalendarGroupNode =
	| (NodeBase & { kind: 'account'; careers: CareerNode[] })
	| CareerNode
	| (NodeBase & { kind: 'programme' | 'imported'; calendar: ExternalCalendar });

export type CareerNode = NodeBase & {
	kind: 'career';
	career: Career;
	/** The career's short name: "Informatica L". */
	label: string;
	open: boolean;
};

export type ExternalCalendarNode = Extract<CalendarGroupNode, { kind: 'programme' | 'imported' }>;

export interface CalendarTree {
	account: Extract<CalendarGroupNode, { kind: 'account' }>;
	calendars: ExternalCalendarNode[];
	/** Every feed in list order: the careers', the account's, then the external calendars'. */
	entries: CalendarEntry[];
	byId: ReadonlyMap<string, CalendarEntry>;
}

export interface TreeInput {
	careers: readonly Career[];
	calendars: readonly ExternalCalendar[];
	views: readonly ViewSettings[];
	/** Whether some deadline belongs to no career, which "Altre scadenze" then lists. */
	otherDeadlines: boolean;
}

/** The feeds of a node and of its sub-groups, in list order. */
export function nodeEntries(node: CalendarGroupNode): CalendarEntry[] {
	return node.kind === 'account'
		? [...node.careers.flatMap((career) => career.entries), ...node.entries]
		: node.entries;
}

export type GroupVisibility = 'all' | 'some' | 'none';

/** Whether all, some or none of a group's feeds show: its three-state checkbox. */
export function nodeVisibility(node: CalendarGroupNode): GroupVisibility {
	const entries = nodeEntries(node);
	const shown = entries.filter((entry) => entry.visible).length;
	return shown === 0 ? 'none' : shown === entries.length ? 'all' : 'some';
}

export function calendarTree(input: TreeInput): CalendarTree {
	const views = new Map(input.views.map((view) => [view.id, view]));
	const entry = (
		groupId: string,
		source: SystemSource,
		defaults: { visible: boolean },
		flags: { other?: boolean; examDates?: boolean } = {}
	): CalendarEntry => {
		const id = entryId(groupId, source);
		const view = views.get(id);
		const recolorable = source !== 'exam';
		return {
			id,
			groupId,
			source,
			visible: view?.visible ?? defaults.visible,
			colorKey: recolorable ? (view?.colorKey ?? null) : null,
			recolorable,
			other: flags.other ?? false,
			examDates: flags.examDates ?? false,
			shownByDefault: defaults.visible
		};
	};

	const labels = careerShortLabels(input.careers);
	const careers: CareerNode[] = orderedCareers(input.careers).map((career) => {
		const id = careerCalendarId(career.id);
		const open = isOpenCareer(career);
		const defaults = { visible: open };
		return {
			kind: 'career',
			id,
			career,
			label: labels.get(career.id) ?? career.description,
			open,
			collapsed: views.get(id)?.collapsed ?? !open,
			entries: (['lesson', 'exam', 'deadline'] as const).map((source) =>
				entry(id, source, defaults)
			)
		};
	});

	const accountEntries = [
		entry(ACCOUNT_CALENDAR, 'appointment', { visible: true }),
		entry(ACCOUNT_CALENDAR, 'library', { visible: true }),
		...(input.otherDeadlines
			? [entry(ACCOUNT_CALENDAR, 'deadline', { visible: true }, { other: true })]
			: [])
	];
	const account = {
		kind: 'account' as const,
		id: ACCOUNT_CALENDAR,
		careers,
		entries: accountEntries,
		collapsed: views.get(ACCOUNT_CALENDAR)?.collapsed ?? false
	};

	const calendars: ExternalCalendarNode[] = input.calendars.map((calendar) => {
		const id = externalCalendarId(calendar.id);
		const sources: SystemSource[] = [
			...(calendar.include.lessons ? (['lesson'] as const) : []),
			...(calendar.include.exams ? (['exam'] as const) : [])
		];
		return {
			kind: calendar.kind,
			id,
			calendar,
			collapsed: views.get(id)?.collapsed ?? false,
			entries: sources.map((source) =>
				entry(id, source, { visible: true }, { examDates: source === 'exam' })
			)
		};
	});

	const entries = [...nodeEntries(account), ...calendars.flatMap((item) => item.entries)];
	return { account, calendars, entries, byId: new Map(entries.map((item) => [item.id, item])) };
}

/** The colour a feed's events take; null where lessons take their course's colour. */
export function entrySwatch(entry: Pick<CalendarEntry, 'colorKey' | 'source'>): Swatch | null {
	if (entry.colorKey) return colorKeySwatch(entry.colorKey);
	return entry.source === 'lesson' ? null : sourceSwatches[entry.source];
}

/** The colours of events whose feed has one of the user's, by event id. */
export function eventColors(
	owners: ReadonlyMap<string, string>,
	tree: Pick<CalendarTree, 'byId'>
): CalendarColors {
	const colors = new Map<string, Swatch>();
	for (const [eventId, owner] of owners) {
		const key = tree.byId.get(owner)?.colorKey;
		if (key) colors.set(eventId, colorKeySwatch(key));
	}
	return colors;
}
