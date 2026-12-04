import { isIsoDate } from '#lib/format/days.ts';
import { isColorKey } from './colors.ts';
import type {
	CalendarFolder,
	CalendarOrigin,
	CalendarSettings,
	UserCalendar,
	UserEventSeries
} from './model.ts';
import { eventStatus, ROME_ZONE } from './model.ts';
import { parseRule } from './recurrence.ts';

/*
 * The .mybicocca.json bundle: a lossless backup of the user's calendars, and the way to hand a
 * calendar to a friend. Its field names are the ones a sync payload will use. It never holds an
 * account, career or device id.
 *
 * Reading is lenient record by record: unknown keys are dropped, a record that breaks a rule is
 * skipped and counted, and the rest still load.
 */

export const BUNDLE_FORMAT = 'mybicocca.calendars';
export const BUNDLE_VERSION = 1;
export const BUNDLE_EXTENSION = '.mybicocca.json';

/** A backup restores into the same person's account; a share is always imported as a copy. */
export type BundlePurpose = 'backup' | 'share';

export interface CalendarBundle {
	format: typeof BUNDLE_FORMAT;
	version: number;
	purpose: BundlePurpose;
	exportedAt: string;
	generator: { platform: string; appVersion: string };
	timeZone: string;
	folders: CalendarFolder[];
	calendars: UserCalendar[];
	settings: CalendarSettings[];
	events: UserEventSeries[];
}

export interface BundleSkips {
	folders: number;
	calendars: number;
	settings: number;
	events: number;
}

export type BundleError = 'unsupported-version' | 'not-a-bundle';

export type DecodedBundle =
	| { error: null; bundle: CalendarBundle; skipped: BundleSkips }
	| { error: BundleError; bundle: null; skipped: null };

type Json = Record<string, unknown>;

/** Thrown inside a record's decoder when the record breaks a rule; never escapes this module. */
class InvalidRecord extends Error {}

const isObject = (value: unknown): value is Json =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

function required(record: Json, key: string): string {
	const value = record[key];
	if (typeof value !== 'string' || !value.trim()) throw new InvalidRecord(key);
	return value;
}

function optional(record: Json, key: string): string | null {
	const value = record[key];
	if (value === undefined || value === null) return null;
	if (typeof value !== 'string') throw new InvalidRecord(key);
	return value;
}

function flag(record: Json, key: string, fallback: boolean): boolean {
	const value = record[key];
	if (value === undefined || value === null) return fallback;
	if (typeof value !== 'boolean') throw new InvalidRecord(key);
	return value;
}

/** The largest whole number Android's Int holds. */
const MAX_INT = 2_147_483_647;

function whole(record: Json, key: string, fallback: number): number {
	const value = record[key];
	if (value === undefined || value === null) return fallback;
	if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > MAX_INT)
		throw new InvalidRecord(key);
	return value;
}

const INSTANT = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,9})?)?Z$/;

/** A UTC instant as both apps write it; offsets and looser forms are refused. */
function isInstant(value: string): boolean {
	const match = INSTANT.exec(value);
	return match !== null && isIsoDate(match[1]);
}

function instant(record: Json, key: string): string {
	const value = required(record, key);
	if (!isInstant(value)) throw new InvalidRecord(key);
	return value;
}

function optionalInstant(record: Json, key: string): string | null {
	const value = optional(record, key);
	if (value !== null && !isInstant(value)) throw new InvalidRecord(key);
	return value;
}

function day(record: Json, key: string): string {
	const value = required(record, key);
	if (!isIsoDate(value)) throw new InvalidRecord(key);
	return value;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function time(record: Json, key: string): string | null {
	const value = optional(record, key);
	if (value !== null && !TIME.test(value)) throw new InvalidRecord(key);
	return value;
}

function decodeFolder(record: Json): CalendarFolder {
	return {
		id: required(record, 'id'),
		name: required(record, 'name'),
		sortOrder: whole(record, 'sortOrder', 0),
		collapsed: flag(record, 'collapsed', false),
		createdAt: instant(record, 'createdAt'),
		updatedAt: instant(record, 'updatedAt'),
		deletedAt: optionalInstant(record, 'deletedAt')
	};
}

function decodeOrigin(value: unknown): CalendarOrigin | null {
	if (value === undefined || value === null) return null;
	if (!isObject(value)) throw new InvalidRecord('origin');
	return {
		fileName: optional(value, 'fileName'),
		icsName: optional(value, 'icsName'),
		prodId: optional(value, 'prodId'),
		copiedFrom: optional(value, 'copiedFrom'),
		importedAt: optionalInstant(value, 'importedAt')
	};
}

function decodeCalendar(record: Json): UserCalendar {
	return {
		id: required(record, 'id'),
		// Open: an unknown kind is kept, a missing one is a plain local calendar.
		kind: optional(record, 'kind')?.trim() || 'LOCAL',
		name: required(record, 'name'),
		description: optional(record, 'description'),
		ownerId: optional(record, 'ownerId'),
		origin: decodeOrigin(record.origin),
		createdAt: instant(record, 'createdAt'),
		updatedAt: instant(record, 'updatedAt'),
		deletedAt: optionalInstant(record, 'deletedAt')
	};
}

function decodeSettings(record: Json): CalendarSettings {
	const colorKey = optional(record, 'colorKey');
	return {
		calendarId: required(record, 'calendarId'),
		// A colour this app doesn't know falls back to the default.
		colorKey: isColorKey(colorKey) ? colorKey : null,
		visible: flag(record, 'visible', true),
		folderId: optional(record, 'folderId'),
		sortOrder: whole(record, 'sortOrder', 0),
		updatedAt: instant(record, 'updatedAt')
	};
}

function decodeEvent(record: Json): UserEventSeries {
	const allDay = flag(record, 'allDay', false);
	const startDate = day(record, 'startDate');
	const endDate = day(record, 'endDate');
	if (endDate < startDate) throw new InvalidRecord('endDate');
	let startTime: string | null;
	let endTime: string | null;
	if (allDay) {
		// Times mean nothing on an all-day event, so only their type is checked.
		optional(record, 'startTime');
		optional(record, 'endTime');
		startTime = null;
		endTime = null;
	} else {
		startTime = time(record, 'startTime');
		endTime = time(record, 'endTime');
		if (startTime === null) throw new InvalidRecord('startTime');
		endTime ??= startTime;
		if (startDate === endDate && endTime < startTime) throw new InvalidRecord('endTime');
	}
	const rrule = optional(record, 'rrule');
	if (rrule !== null && !parseRule(rrule)) throw new InvalidRecord('rrule');
	const exDates = record.exDates ?? [];
	if (
		!Array.isArray(exDates) ||
		!exDates.every((date) => typeof date === 'string' && isIsoDate(date))
	) {
		throw new InvalidRecord('exDates');
	}
	const course = record.course;
	if (course !== undefined && course !== null && !isObject(course))
		throw new InvalidRecord('course');
	const recurrenceDate = optional(record, 'recurrenceDate') || null;
	if (recurrenceDate !== null && !isIsoDate(recurrenceDate))
		throw new InvalidRecord('recurrenceDate');
	const id = required(record, 'id');
	const uid = optional(record, 'uid');
	return {
		id,
		calendarId: required(record, 'calendarId'),
		uid: uid?.trim() ? uid : `${id}@mybicocca`,
		title: typeof record.title === 'string' ? record.title : required(record, 'title'),
		notes: optional(record, 'notes'),
		location: optional(record, 'location'),
		url: optional(record, 'url'),
		course: isObject(course)
			? { activityCode: required(course, 'activityCode'), name: required(course, 'name') }
			: null,
		startDate,
		endDate,
		allDay,
		startTime,
		endTime,
		timeZone: optional(record, 'timeZone') ?? ROME_ZONE,
		rrule,
		exDates: [...new Set(exDates as string[])].sort(),
		seriesId: optional(record, 'seriesId'),
		recurrenceDate,
		status: eventStatus(optional(record, 'status')),
		sequence: whole(record, 'sequence', 0),
		createdAt: instant(record, 'createdAt'),
		updatedAt: instant(record, 'updatedAt'),
		deletedAt: optionalInstant(record, 'deletedAt')
	};
}

function decodeList<T>(
	value: unknown,
	decode: (record: Json) => T
): { records: T[]; skipped: number } {
	const records: T[] = [];
	let skipped = 0;
	for (const entry of Array.isArray(value) ? value : []) {
		try {
			if (!isObject(entry)) throw new InvalidRecord('entry');
			records.push(decode(entry));
		} catch (error) {
			if (!(error instanceof InvalidRecord)) throw error;
			skipped++;
		}
	}
	return { records, skipped };
}

/** The kinds of record a bundle lists, as the store keys them. */
export type RecordKind = 'folder' | 'calendar' | 'settings' | 'event';

export interface RecordOf {
	folder: CalendarFolder;
	calendar: UserCalendar;
	settings: CalendarSettings;
	event: UserEventSeries;
}

const decoders: { [K in RecordKind]: (record: Json) => RecordOf[K] } = {
	folder: decodeFolder,
	calendar: decodeCalendar,
	settings: decodeSettings,
	event: decodeEvent
};

/** One record read with the bundle's rules; null when it breaks one. */
export function decodeRecord<K extends RecordKind>(kind: K, value: unknown): RecordOf[K] | null {
	if (!isObject(value)) return null;
	try {
		return decoders[kind](value);
	} catch (error) {
		if (!(error instanceof InvalidRecord)) throw error;
		return null;
	}
}

const failure = (error: BundleError): DecodedBundle => ({ error, bundle: null, skipped: null });

/** Reads a bundle file's text. A newer version is refused whole: its meaning may have changed. */
export function decodeBundle(text: string): DecodedBundle {
	let root: unknown;
	try {
		root = JSON.parse(text.replace(/^\uFEFF/, ''));
	} catch {
		return failure('not-a-bundle');
	}
	if (!isObject(root) || root.format !== BUNDLE_FORMAT) return failure('not-a-bundle');
	const version = root.version;
	if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
		return failure('not-a-bundle');
	}
	if (version > BUNDLE_VERSION) return failure('unsupported-version');
	const lists = ['folders', 'calendars', 'settings', 'events'] as const;
	if (lists.some((key) => root[key] !== undefined && !Array.isArray(root[key]))) {
		return failure('not-a-bundle');
	}

	const folders = decodeList(root.folders, decodeFolder);
	const calendars = decodeList(root.calendars, decodeCalendar);
	const settings = decodeList(root.settings, decodeSettings);
	const events = decodeList(root.events, decodeEvent);
	const generator = isObject(root.generator) ? root.generator : {};
	return {
		error: null,
		bundle: {
			format: BUNDLE_FORMAT,
			version,
			purpose: root.purpose === 'backup' ? 'backup' : 'share',
			exportedAt: typeof root.exportedAt === 'string' ? root.exportedAt : '',
			generator: {
				platform: typeof generator.platform === 'string' ? generator.platform : '',
				appVersion: typeof generator.appVersion === 'string' ? generator.appVersion : ''
			},
			timeZone: typeof root.timeZone === 'string' ? root.timeZone : ROME_ZONE,
			folders: folders.records,
			calendars: calendars.records,
			settings: settings.records,
			events: events.records
		},
		skipped: {
			folders: folders.skipped,
			calendars: calendars.skipped,
			settings: settings.skipped,
			events: events.skipped
		}
	};
}

/** `record` without its null fields, which the file leaves out. */
function compact<T extends object>(record: T): Partial<T> {
	return Object.fromEntries(
		Object.entries(record).filter(([, value]) => value !== null && value !== undefined)
	) as Partial<T>;
}

/**
 * The bundle as file text. Optional fields that are null are left out; defaults are always
 * written, so an older reader needs none of its own.
 */
export function encodeBundle(bundle: CalendarBundle): string {
	const file = {
		format: bundle.format,
		version: bundle.version,
		purpose: bundle.purpose,
		exportedAt: bundle.exportedAt,
		generator: bundle.generator,
		timeZone: bundle.timeZone,
		folders: bundle.folders.map(compact),
		calendars: bundle.calendars.map((calendar) =>
			compact({ ...calendar, origin: calendar.origin && compact(calendar.origin) })
		),
		settings: bundle.settings.map(compact),
		events: bundle.events.map(compact)
	};
	return `${JSON.stringify(file, null, 2)}\n`;
}
