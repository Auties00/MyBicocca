import type { Clash, Item, Reading, Recording } from '@mybicocca/lab-server/protocol';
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
