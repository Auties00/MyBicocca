import type { Recording } from '@mybicocca/lab-server/protocol';
import { lookOf } from './phones/phones.ts';
import { fullDate } from '#lib/when.ts';

/** A value of the manifest as text; null if it isn't there or says nothing. */
function said(part: Record<string, unknown>, key: string): string | null {
	const v = part[key];
	if (typeof v === 'number' && Number.isFinite(v)) return String(v);
	return (typeof v === 'string' && v.trim()) || null;
}

/** When it was recorded; null if the phone didn't say. */
export function startOf({ clock }: Recording): number | null {
	const ms = clock.wall_ms;
	return typeof ms === 'number' && ms > 0 ? ms : null;
}

const timeOf = (r: Recording) => startOf(r) ?? r.uploadedAtMs;

/** What the phone app calls its tests. */
const TESTS: Record<string, string> = {
	E2: 'Beacon RSSI vs distance',
	E3: 'Phone-to-phone differences',
	E4: 'Beacon interval & power',
	E4b: 'Screen off & background',
	E5: 'Corridor walk',
	E6: 'Steps & heading',
	E8: 'Barometer',
	E9: 'Magnetic repeat walks',
	E10: 'Wi-Fi fingerprints & RTT',
	E11: 'Busy hour corridor walk'
};

/** And their fields, with the unit of those that have one. */
const FIELDS: Record<string, [name: string, unit?: string]> = {
	route: ['Route'],
	dir: ['Direction'],
	pace: ['Pace'],
	mode: ['Mode'],
	layout: ['Layout'],
	d: ['Distance', ' m'],
	beacon: ['Beacon'],
	setting: ['Setting'],
	orient: ['Orientation', '°'],
	walker: ['Walker'],
	steps: ['Steps counted'],
	offset: ['Offset', ' m'],
	cp: ['Checkpoint'],
	face: ['Facing']
};

const spaced = (v: string) => v.replaceAll(/[-_]/g, ' ');

export interface TestField {
	/** Empty if the id gives only a value. */
	name: string;
	value: string;
}

export interface Test {
	/** "E5"; null if the phone didn't say, or something else. */
	code: string | null;
	/** "Corridor walk", or the id if it is none of the known tests. */
	name: string | null;
	fields: TestField[];
}

/** What was tested, from an id like "E5-route=R1-dir=out". */
export function testOf({ setup }: Recording): Test {
	const id = said(setup, 'test_id') ?? '';
	const [head, ...rest] = id.split(/-(?=[A-Za-z]\w*=)/);
	const [, code = null, extra] = /^(E\d+[a-z]?)(?:-(.*))?$/.exec(head) ?? [];
	const written = rest.map((f): [string, string] => {
		const cut = f.indexOf('=');
		return [f.slice(0, cut), f.slice(cut + 1)];
	});
	const given = written.length > 0 ? written : Object.entries(setup.template_fields ?? {});
	const fields = given
		.filter((f): f is [string, string] => typeof f[1] === 'string' && f[1] !== '')
		.map(([key, v]): TestField => {
			const [name, unit = ''] = FIELDS[key] ?? [key];
			return { name, value: (key === 'mode' ? spaced(v) : v) + unit };
		});
	if (extra) fields.unshift({ name: '', value: extra });
	const carried = spaced(said(setup, 'carry_mode') ?? '');
	if (carried && !fields.some((f) => f.value === carried))
		fields.push({ name: 'Carried', value: carried });
	return { code, name: (code && TESTS[code]) || head || null, fields };
}

/** The same in one line: "E5 Corridor walk". */
export function titleOf(r: Recording): string {
	const { code, name } = testOf(r);
	if (!name) return r.name;
	return code && !name.startsWith(code) ? `${code} ${name}` : name;
}

export interface PhoneLook {
	/** What the phone was called, or else its model. */
	name: string;
	/** What it is called in shops; null if that is the name already, or unknown. */
	model: string | null;
	picture: string | null;
}

export function phoneOf({ phone }: Recording): PhoneLook {
	const look = lookOf(said(phone, 'model'));
	const label = said(phone, 'label');
	return {
		name: label ?? look.name ?? 'Unknown phone',
		model: label ? look.name : null,
		picture: look.picture
	};
}

/** The rest of what is known, for whoever unfolds it. */
export function detailsOf(r: Recording): [name: string, value: string][] {
	const { setup, phone } = r;
	const floor = said(setup, 'floor');
	const os = said(phone, 'os');
	const all: [string, string | null][] = [
		['Walked by', said(setup, 'operator')],
		['Marked by', said(setup, 'marker')],
		['Place', [said(setup, 'building'), floor && `floor ${floor}`].filter(Boolean).join(', ')],
		['Recording mode', spaced(said(setup, 'recording_mode') ?? '')],
		['System', os && /^\d/.test(os) ? `Android ${os}` : os],
		['Map', r.venueRev === null ? null : `as of revision ${r.venueRev}`],
		['Uploaded', fullDate(r.uploadedAtMs)],
		['File name', r.name]
	];
	return all.filter((d): d is [string, string] => !!d[1]);
}

/** The readings worth telling, in the words of whoever walked. */
const READINGS: Record<string, string> = {
	marks: 'Marks',
	ble: 'Beacon packets',
	acc: 'Accelerometer',
	gyro: 'Gyroscope',
	mag: 'Compass',
	baro: 'Barometer',
	steps: 'Steps',
	wifi: 'Wi-Fi',
	rtt: 'Wi-Fi ranging',
	gnss: 'GPS',
	live: 'Live position'
};

export const readingsOf = ({ rows }: Recording) =>
	Object.entries(READINGS).flatMap(([key, name]) =>
		rows[key] ? [{ name, count: rows[key] }] : []
	);

export const notesOf = ({ setup }: Recording) => said(setup, 'notes');

export function found(r: Recording, query: string): boolean {
	const { name, model } = phoneOf(r);
	const { code, name: test, fields } = testOf(r);
	const words = [
		r.uploadedBy,
		notesOf(r),
		name,
		model,
		code,
		test,
		...fields.map((f) => `${f.name} ${f.value}`),
		...detailsOf(r).map(([, v]) => v)
	]
		.join('\n')
		.toLowerCase();
	return query
		.toLowerCase()
		.split(/\s+/)
		.every((w) => words.includes(w));
}

/** One day in the building. */
export interface Visit {
	day: string;
	recordings: Recording[];
	size: number;
}

const DAY = new Intl.DateTimeFormat('en-GB', {
	weekday: 'long',
	day: 'numeric',
	month: 'long',
	year: 'numeric'
});

/** Newest first, a day at a time. */
export function visitsOf(recordings: readonly Recording[]): Visit[] {
	const byDay = Map.groupBy(
		recordings.toSorted((a, b) => timeOf(b) - timeOf(a)),
		(r) => DAY.format(timeOf(r)).replace(',', '')
	);
	return [...byDay].map(([day, on]) => ({ day, recordings: on, size: sizeOf(on) }));
}

export const sizeOf = (recordings: readonly Recording[]) =>
	recordings.reduce((sum, r) => sum + r.size, 0);

/** "45 s", "2 min 05 s". */
export function lasting(ms: number): string {
	const s = Math.round(ms / 1000);
	if (s < 60) return `${s} s`;
	return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}

/** "4.2 MB". */
export function megabytes(bytes: number): string {
	if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
	return `${(bytes / 1e6).toFixed(bytes < 1e8 ? 1 : 0)} MB`;
}
