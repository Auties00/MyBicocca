import type { Item, Reading } from '@mybicocca/lab-server/protocol';
import { byTitle, doubledBeacons } from './items.ts';

type Beacon = Item<'beacon'>;

/** An estimate: a new battery reads about 3300, and its voltage only drops near the end. */
const LOW_BATTERY_MV = 2700;
const DAY_MS = 86_400_000;

export type Concern =
	| { what: 'battery'; mv: number }
	/** Not heard although others on its floor were, `days` later; null if it never was. */
	| { what: 'quiet'; days: number | null }
	| { what: 'doubled'; others: Beacon[] }
	| { what: 'photo' }
	| { what: 'wall' };

/** Whether it can spoil the positioning, rather than only being missing from the notes. */
export const isPressing = ({ what }: Concern) => what !== 'photo' && what !== 'wall';

/**
 * The mounted beacons with something to check, and what, most pressing first. A floor nobody walked
 * says nothing about its beacons, so a quiet one is only one that others on its floor outlasted.
 */
export function attention(
	beacons: Iterable<Beacon>,
	readings: ReadonlyMap<string, Reading>
): { beacon: Beacon; concerns: Concern[] }[] {
	const all = [...beacons];
	const mounted = all.filter((b) => b.fields.status === 'mounted');
	const doubled = doubledBeacons(all);
	const lastHeard = new Map<string, number>();
	for (const { id, fields } of mounted) {
		const seen = readings.get(id)?.seenAtMs;
		if (seen && fields.floor)
			lastHeard.set(fields.floor, Math.max(lastHeard.get(fields.floor) ?? 0, seen));
	}
	const found = mounted.map((beacon) => {
		const { floor, photo, wall } = beacon.fields;
		const reading = readings.get(beacon.id);
		const concerns: Concern[] = [];
		const others = doubled.get(beacon.id);
		if (others) concerns.push({ what: 'doubled', others });
		// A battery changed since the reading makes it say nothing about the new one.
		const changed = beacon.fields.batteryResetAtMs ?? 0;
		if (reading?.battMv && reading.battMv < LOW_BATTERY_MV && reading.seenAtMs > changed)
			concerns.push({ what: 'battery', mv: reading.battMv });
		const newest = lastHeard.get(floor ?? '');
		if (newest) {
			// One added after the last walk hasn't had a chance to be heard.
			const since = reading?.seenAtMs ?? beacon.fields.createdAtMs ?? 0;
			const days = Math.floor((newest - since) / DAY_MS);
			if (days >= 1) concerns.push({ what: 'quiet', days: reading ? days : null });
		}
		if (!photo) concerns.push({ what: 'photo' });
		if (!wall) concerns.push({ what: 'wall' });
		return { beacon, concerns };
	});
	const rank = ({ concerns }: { concerns: Concern[] }) =>
		['doubled', 'battery', 'quiet', 'photo', 'wall'].indexOf(concerns[0].what);
	return found
		.filter((f) => f.concerns.length > 0)
		.sort((a, b) => rank(a) - rank(b) || byTitle(a.beacon, b.beacon));
}
