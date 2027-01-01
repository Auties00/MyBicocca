import type { Clash, Grid, Item, Reading, Recording } from '@mybicocca/lab-server/protocol';
import type { BuildingApi } from '#lib/api.ts';
import type { Crowd } from '#lib/people/crowd.ts';

/** What the home page tells of a building, asked for in one go. */
export interface Facts {
	building: string;
	/** The highest first. */
	floors: Item<'floor'>[];
	beacons: Item<'beacon'>[];
	readings: ReadonlyMap<string, Reading>;
	clashes: Clash[];
	/** The newest first; null for those who may not see them. */
	recordings: Recording[] | null;
}

export async function factsOf(
	building: string,
	api: BuildingApi,
	may: Crowd['may']
): Promise<Facts> {
	const [{ items }, readings, clashes, recordings] = await Promise.all([
		api.some('floor', 'beacon'),
		api.readings(),
		api.clashes(),
		may('recordings', 'view') ? api.recordings() : null
	]);
	return {
		building,
		floors: items.filter((i) => i.kind === 'floor').sort((a, b) => b.fields.level - a.fields.level),
		beacons: items.filter((i) => i.kind === 'beacon'),
		readings: new Map(readings.map((r) => [r.beacon, r])),
		clashes,
		recordings: recordings && recordings.toSorted((a, b) => b.uploadedAtMs - a.uploadedAtMs)
	};
}

/** "18.4 h", or "42 min" while it is less than an hour; null if no recording says how long it is. */
export function recorded(recordings: readonly Recording[]): string | null {
	const ms = recordings.reduce((sum, r) => sum + (r.durationMs ?? 0), 0);
	if (ms === 0) return null;
	const hours = ms / 3_600_000;
	if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
	return `${hours.toLocaleString('en-GB', { maximumFractionDigits: hours < 100 ? 1 : 0 })} h`;
}

/** How the beacons do; `bad` if someone has to look at one. */
export function mounting(
	beacons: readonly Item<'beacon'>[],
	toCheck: number
): { text: string; bad: boolean } {
	const up = beacons.filter((b) => b.fields.status === 'mounted').length;
	const mounted = up === beacons.length ? 'All mounted' : `${up} mounted`;
	return { text: `${mounted}, ${toCheck || 'none'} to check`, bad: toCheck > 0 };
}

/** Whether the walkable areas still fit the plan, which someone may have changed since. */
export function walkable(grids: readonly Grid[]): string {
	const old = grids.filter((g) => g.stale).map((g) => g.floor);
	if (grids.length === 0) return 'No walkable areas yet';
	if (old.length === 0) return 'Walkable areas up to date';
	return `Walkable areas out of date on ${old.length === 1 ? `floor ${old[0]}` : `${old.length} floors`}`;
}

/** The walls of each floor as the data of an SVG path, in metres and with y upwards as on the plans. */
export async function wallsOf(api: BuildingApi): Promise<ReadonlyMap<string, string>> {
	const { items } = await api.walls();
	const paths = new Map<string, string>();
	for (const item of items) {
		if (item.kind !== 'line') continue;
		const { floor, points } = item.fields;
		const pairs = points.map((n) => +n.toFixed(2)).join(' ');
		paths.set(floor, `${paths.get(floor) ?? ''}M${pairs}`);
	}
	return paths;
}
