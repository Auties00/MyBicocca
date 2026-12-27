import type { Recording } from '@mybicocca/lab-server/protocol';
import { lookOf } from './phones/phones.ts';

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

/** The words around the values of a test's fields; the others are shown as "key value". */
const PHRASES: Record<string, (v: string) => string> = {
	route: (v) => `route ${v}`,
	dir: (v) => v,
	pace: (v) => `${v} pace`,
	mode: (v) => v,
	d: (v) => `${v} m`,
	setting: (v) => v
};

export interface Test {
	/** Its code and what it is mainly about: "E5, route R1". Null if the phone didn't say. */
	title: string | null;
	about: string;
}

/** What was tested, from an id like "E5-route=R1-dir=out". */
export function testOf({ setup }: Recording): Test {
	const [code, ...rest] = (said(setup, 'test_id') ?? '').split(/-(?=[A-Za-z]\w*=)/);
	const written = rest.map((f): [string, string] => {
		const cut = f.indexOf('=');
		return [f.slice(0, cut), f.slice(cut + 1)];
	});
	const template = setup.template_fields;
	const fields = written.length > 0 ? written : Object.entries(template ?? {});
	const parts = fields
		.filter((f): f is [string, string] => typeof f[1] === 'string' && f[1] !== '')
		.map(([key, v]) => PHRASES[key]?.(v) ?? `${key} ${v}`);
	const carried = said(setup, 'carry_mode');
	if (carried && !fields.some(([, v]) => v === carried)) parts.push(carried);
	const [main, ...others] = parts;
	return { title: [code, main].filter(Boolean).join(', ') || null, about: others.join(', ') };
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
		['File name', r.name],
		['Walked by', said(setup, 'operator')],
		['Marked by', said(setup, 'marker')],
		['Place', [said(setup, 'building'), floor && `floor ${floor}`].filter(Boolean).join(', ')],
		['Mode', said(setup, 'recording_mode')?.replaceAll('_', ' ') ?? null],
		['System', os && /^\d/.test(os) ? `Android ${os}` : os],
		['Map', r.venueRev === null ? null : `as of revision ${r.venueRev}`]
	];
	return all.filter((d): d is [string, string] => !!d[1]);
}

export const notesOf = ({ setup }: Recording) => said(setup, 'notes');

export function found(r: Recording, query: string): boolean {
	const { name, model } = phoneOf(r);
	const { title, about } = testOf(r);
	const words = [
		r.uploadedBy,
		notesOf(r),
		name,
		model,
		title,
		about,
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
