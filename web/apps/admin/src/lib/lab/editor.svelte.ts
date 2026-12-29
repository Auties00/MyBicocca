/* eslint-disable svelte/prefer-svelte-reactivity -- the selection is replaced whole, never changed in place */
import type { AreaUse, BeaconStatus, Kind, LineLayer, Spot } from '@mybicocca/lab-server/protocol';
import type { Sort } from './items.ts';

export type Tool = 'select' | 'beacon' | 'checkpoint' | 'room' | 'line' | 'area';

export type Layer =
	'walls' | 'openings' | 'stairs' | 'rooms' | 'beacons' | 'checkpoints' | 'walkable';

export const LINE_LAYERS: Record<LineLayer, string> = {
	walls: 'Wall',
	openings: 'Door or opening',
	stairs: 'Stairs'
};

export const AREA_USES: Record<AreaUse, string> = {
	corridor: 'Corridor',
	room: 'Room',
	stairs: 'Stairs',
	lift: 'Lift',
	blocked: 'Not walkable'
};

export const STATUSES: Record<BeaconStatus, string> = {
	mounted: 'Mounted',
	spare: 'Spare',
	missing: 'Missing',
	broken: 'Broken',
	excluded: 'Not ours'
};

export const KIND_NAMES: Record<Kind, [string, string]> = {
	beacon: ['beacon', 'beacons'],
	checkpoint: ['checkpoint', 'checkpoints'],
	route: ['route', 'routes'],
	room: ['room', 'rooms'],
	line: ['line', 'lines'],
	area: ['correction', 'corrections'],
	phone: ['phone', 'phones'],
	floor: ['floor', 'floors']
};

/** What the person is doing: the tool in hand, what is selected and what is shown. */
export class Editor {
	tool = $state<Tool>('select');
	lineLayer = $state<LineLayer>('walls');
	areaUse = $state<AreaUse>('corridor');
	/** Item keys, "kind id". */
	selection = $state.raw<ReadonlySet<string>>(new Set());
	layers = $state<Record<Layer, boolean>>({
		walls: true,
		openings: true,
		stairs: true,
		rooms: true,
		beacons: true,
		checkpoints: true,
		walkable: false
	});
	/** How the list shows the beacons. */
	list = $state<{ sort: Sort; tiles: boolean }>({ sort: 'floor', tiles: false });
	/** The beacon the next click on the map puts there. */
	placing = $state<string | null>(null);
	/** The route the next clicked checkpoints are added to. */
	routing = $state<string | null>(null);
	/** An item just made, whose name the person types next. */
	fresh = $state<string | null>(null);
	/** Asks the map to show an item; a new object asks again. `again` if it was open already. */
	shown = $state.raw<{ key: string; again: boolean } | null>(null);
	/** Asks the map to go where someone else is, without choosing anything there. */
	visited = $state.raw<{ who: string; at: Spot } | null>(null);

	pick(tool: Tool): void {
		this.tool = tool;
		this.placing = null;
		this.routing = null;
		if (tool === 'area') this.layers.walkable = true;
		if (tool === 'line') this.layers[this.lineLayer] = true;
	}

	select(...keys: string[]): void {
		this.selection = new Set(keys);
		if (this.routing && !keys.includes(`route ${this.routing}`)) this.routing = null;
	}

	toggle(key: string): void {
		const next = new Set(this.selection);
		if (!next.delete(key)) next.add(key);
		this.selection = next;
	}

	/** Lets the next clicks on the map add checkpoints to a route, or stops that. */
	route(id: string | null): void {
		this.routing = id;
		if (id) this.layers.checkpoints = true;
	}

	/** Selects an item that was just made, ready to be named. */
	made(key: string): void {
		this.pick('select');
		this.select(key);
		this.fresh = key;
	}

	/** Selects an item and brings it into view. */
	show(key: string): void {
		const again = this.selection.size === 1 && this.selection.has(key);
		this.select(key);
		this.shown = { key, again };
	}
}
