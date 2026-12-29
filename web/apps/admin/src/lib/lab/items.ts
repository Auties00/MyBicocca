import type { AnyItem, Edit, Item, Kind, Reading } from '@mybicocca/lab-server/protocol';
import { estimate, isFlat } from './beacon/battery.ts';
import { AREA_USES, LINE_LAYERS } from './editor.svelte.ts';
import { keyOf } from './edits.ts';
import type { Print } from './beacon/model.svelte.ts';
import type { Venue } from './venue.svelte.ts';

export function titleOf(item: AnyItem): string {
	switch (item.kind) {
		case 'floor':
			return `Floor ${item.id}`;
		case 'line':
			return LINE_LAYERS[item.fields.layer];
		case 'area':
			return `Correction: ${AREA_USES[item.fields.use].toLowerCase()}`;
		case 'room':
			return item.fields.number || item.fields.name || item.fields.use || 'Room';
		case 'beacon':
			return item.fields.label;
		default:
			return item.fields.name;
	}
}

/** What a person might type to find an item. */
function wordsOf(item: AnyItem): (string | null | undefined)[] {
	switch (item.kind) {
		case 'beacon': {
			const { label, code, broadcastId, otherIds, mac, place } = item.fields;
			return [label, code, broadcastId, ...(otherIds ?? []), mac, place];
		}
		case 'checkpoint':
			return [item.fields.name, item.fields.description];
		case 'room':
			return [item.fields.number, item.fields.name, item.fields.use];
		case 'route':
			return [item.fields.name];
		default:
			return [];
	}
}

export function matches(item: AnyItem, query: string): boolean {
	const wanted = query.trim().toLowerCase();
	return wordsOf(item).some((w) => w?.toLowerCase().includes(wanted));
}

const collator = new Intl.Collator('en', { numeric: true });

export const byTitle = (a: AnyItem, b: AnyItem) => collator.compare(titleOf(a), titleOf(b));

export const SORTS = {
	floor: 'Floor',
	name: 'Name',
	code: 'Code',
	signal: 'Strongest signal',
	seen: 'Last heard',
	battery: 'Emptiest battery'
} as const;

export type Sort = keyof typeof SORTS;

/** In another order than by floor; those that can't tell come last. */
export function sorted(
	beacons: readonly Item<'beacon'>[],
	by: Sort,
	readings: ReadonlyMap<string, Reading>
): Item<'beacon'>[] {
	const all = beacons.toSorted(byTitle);
	if (by === 'code')
		return all.sort((a, b) =>
			collator.compare(a.fields.code || '\uffff', b.fields.code || '\uffff')
		);
	const worth = (b: Item<'beacon'>): number | null | undefined => {
		const reading = readings.get(b.id);
		if (by === 'signal') return reading?.rssi;
		if (by === 'seen') return reading?.seenAtMs;
		if (by === 'battery') {
			const left = estimate(b.fields)?.left;
			return isFlat(b.fields, reading) ? 1 : left === undefined ? null : -left;
		}
		return null;
	};
	const worths = new Map(all.map((b) => [b, worth(b) ?? -Infinity]));
	return all.sort((a, b) => {
		const [x, y] = [worths.get(a)!, worths.get(b)!];
		return x === y ? 0 : y - x;
	});
}

/** For each beacon that shares a broadcast ID, the others that broadcast it too. */
export function doubledBeacons(beacons: Iterable<Item<'beacon'>>): Map<string, Item<'beacon'>[]> {
	const byId = new Map<string, Item<'beacon'>[]>();
	for (const beacon of beacons) {
		const { broadcastId, otherIds } = beacon.fields;
		for (const id of new Set([broadcastId, ...(otherIds ?? [])])) {
			if (!id) continue;
			const same = byId.get(id.toLowerCase());
			if (same) same.push(beacon);
			else byId.set(id.toLowerCase(), [beacon]);
		}
	}
	const doubled = new Map<string, Item<'beacon'>[]>();
	for (const same of byId.values()) {
		if (same.length < 2) continue;
		for (const b of same)
			doubled.set(
				b.id,
				[...new Set([...(doubled.get(b.id) ?? []), ...same])].filter((o) => o !== b)
			);
	}
	return doubled;
}

/** The floor an item is on; null for a route, and for a beacon that isn't on the map. */
export function floorOf(item: AnyItem): string | null {
	if (item.kind === 'beacon' && item.fields.x == null) return null;
	return (item.fields as { floor?: string | null }).floor || null;
}

/** What a beacon's case says, as in the phone app. */
export const printOf = ({ fields }: Item<'beacon'>): Print => ({
	name: fields.label,
	below: [fields.building, fields.floor].filter(Boolean).join(' - ')
});

/** Deletes items, taking deleted checkpoints out of the routes through them. */
export function deletion(venue: Venue, keys: Iterable<string>): Edit[] {
	const items = [...keys].map((k) => venue.find(k)).filter((i) => i !== undefined);
	const gone = new Set(items.map(keyOf));
	const edits: Edit[] = [];
	for (const route of venue.items.route.values()) {
		const left = route.fields.checkpoints.filter((c) => !gone.has(`checkpoint ${c}`));
		if (left.length === route.fields.checkpoints.length || gone.has(keyOf(route))) continue;
		edits.push({ op: 'set', kind: 'route', id: route.id, fields: { checkpoints: left } });
	}
	for (const { kind, id } of items) edits.push({ op: 'delete', kind, id });
	return edits;
}

/** The first "CP7"-like name nobody uses yet. */
export function freeName(prefix: string, used: Iterable<string>): string {
	const taken = new Set(used);
	let n = 0;
	while (taken.has(`${prefix}${n}`)) n++;
	return `${prefix}${n}`;
}

/** "3 beacons, 1 room". */
export function countOf(keys: Iterable<string>, names: Record<Kind, [string, string]>): string {
	const counts = new Map<Kind, number>();
	for (const key of keys) {
		const kind = key.slice(0, key.indexOf(' ')) as Kind;
		counts.set(kind, (counts.get(kind) ?? 0) + 1);
	}
	return [...counts].map(([kind, n]) => `${n} ${names[kind][n === 1 ? 0 : 1]}`).join(', ');
}
