import type { Item, Reading } from '@mybicocca/lab-server/protocol';

type Fields = Item<'beacon'>['fields'];

/** What a beacon can broadcast, each on a timer of its own, in the order they are shown. */
export const SLOTS = {
	UID: 'Eddystone UID',
	TLM: 'Telemetry',
	IBEACON: 'iBeacon',
	URL: 'Eddystone URL'
} as const;

export type Slot = keyof typeof SLOTS;

/** The frames that show a slot is on. A web address is never told apart, so it has none. */
const FRAMES: Partial<Record<Slot, string>> = { UID: 'ed_uid', TLM: 'ed_tlm', IBEACON: 'ibeacon' };

const all = Object.keys(SLOTS) as Slot[];

/** The slots that are set, or those that were heard if nobody noted them. */
export function slotsOf({ slots, frames }: Fields): Slot[] {
	if (slots?.length) return all.filter((s) => slots.includes(s));
	return all.filter((s) => frames?.includes(FRAMES[s] ?? ''));
}

/** Set, though no phone ever heard it while it heard the others. */
export const unheard = ({ frames }: Fields, slot: Slot) =>
	!!frames?.length && !!FRAMES[slot] && !frames.includes(FRAMES[slot]);

export const LEVELS = [
	['New', 0.8],
	['Great', 0.5],
	['Good', 0.35],
	['Low', 0.15],
	['Very low', 0.05],
	['Dying', 0]
] as const;

export type Level = (typeof LEVELS)[number][0];

export interface Estimate {
	/** From 1, new, to 0. */
	left: number;
	level: Level;
	replaceByMs: number;
}

/** An estimate too: a new battery reads about 3300, and its voltage only drops near the end. */
export const LOW_BATTERY_MV = 2700;
export const USUAL_INTERVAL_MS = 1000;
const DAY_MS = 86_400_000;

/**
 * How many days a CR2477 lasts, worked out as in the phone app: 850 mAh that can be used, 2 µA asleep
 * and 21 µC for each broadcast. Telemetry goes out at every tenth interval only.
 */
export function lifeDays({ intervalMs, ...fields }: Fields): number | null {
	const slots = slotsOf(fields as Fields);
	if (slots.length === 0) return null;
	const seconds = Math.max(intervalMs ?? USUAL_INTERVAL_MS, 20) / 1000;
	const perSecond = slots.reduce((sum, s) => sum + 1 / (seconds * (s === 'TLM' ? 10 : 1)), 0);
	return (850 * 1000) / (2 + 21 * perSecond) / 24;
}

/** Null until someone notes when the battery went in. */
export function estimate(fields: Fields, now = Date.now()): Estimate | null {
	const { batteryResetAtMs: since } = fields;
	const life = lifeDays(fields);
	if (!since || !life) return null;
	const left = Math.min(Math.max(1 - (now - since) / DAY_MS / life, 0), 1);
	return {
		left,
		level: LEVELS.find(([, least]) => left >= least)![0],
		replaceByMs: since + life * DAY_MS
	};
}

/** Whether a phone measured a nearly flat battery since the last change. */
export const isFlat = (fields: Fields, reading: Reading | undefined): boolean =>
	!!reading?.battMv &&
	reading.battMv < LOW_BATTERY_MV &&
	reading.seenAtMs > (fields.batteryResetAtMs ?? 0);

/** "about 3.4 years", "about 7 months". */
export function lasting(days: number): string {
	if (days >= 365) return `about ${(days / 365).toFixed(1)} years`;
	const months = Math.round(days / 30.4);
	return months > 1 ? `about ${months} months` : `about ${Math.round(days)} days`;
}
