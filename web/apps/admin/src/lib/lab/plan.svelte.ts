/* eslint-disable svelte/prefer-svelte-reactivity -- the plain maps are bookkeeping nothing renders */
import { SvelteMap } from 'svelte/reactivity';
import type { AnyItem, Grid, Item, Kind } from '@mybicocca/lab-server/protocol';
import type { BuildingApi } from '#lib/api.ts';
import type { FloorPlan, Walkable } from './walkable/rasterise.ts';
import type { Done, Job } from './walkable/worker.ts';
import type { Venue } from './venue.svelte.ts';

const SETTLE_MS = 700;
const PLAN_KINDS: readonly Kind[] = ['floor', 'line', 'area', 'room'];

export function planOf(venue: Venue, floor: Item<'floor'>): FloorPlan {
	const here = <K extends 'line' | 'area' | 'room'>(kind: K) =>
		[...(venue.items[kind] as ReadonlyMap<string, Item<K>>).values()]
			.map((i) => i.fields)
			.filter((f) => f.floor === floor.id);
	return {
		level: floor.fields.level,
		bounds: floor.fields.bounds,
		lines: here('line').map(({ layer, points }) => ({ layer, points })),
		rooms: here('room').map(({ number, use, x, y }) => ({ number, use, x, y })),
		areas: here('area')
			.sort((a, b) => a.order - b.order)
			.map(({ use, points }) => ({ use, points }))
	};
}

/**
 * Keeps every floor's walkable areas in step with its plan: worked out here again after a change, and
 * saved for the phones by whoever may edit.
 */
export class WalkableAreas {
	/** What to draw: ours if we have worked them out, else the saved ones. */
	readonly shown = new SvelteMap<string, Grid['grid']>();
	readonly leaks = new SvelteMap<string, Walkable['leaks']>();
	/** Floors being worked out or not saved yet. */
	readonly busy = new SvelteMap<string, true>();

	readonly #venue: Venue;
	readonly #api: BuildingApi;
	readonly #editor: boolean;
	#worker: Worker | null = null;
	#n = 0;
	/** The newest job of each floor; answers to older ones are dropped. */
	readonly #latest = new Map<string, number>();
	readonly #timers = new Map<string, ReturnType<typeof setTimeout>>();
	readonly #floorOf = new Map<number, string>();

	constructor(venue: Venue, api: BuildingApi, editor: boolean) {
		this.#venue = venue;
		this.#api = api;
		this.#editor = editor;
	}

	/** Takes the saved areas, and works out again the ones that are missing or out of date. */
	adopt(grids: ReadonlyMap<string, Grid>): void {
		for (const { id } of this.#venue.items.floor.values()) {
			const saved = grids.get(id);
			if (saved && !this.busy.has(id)) this.shown.set(id, saved.grid);
			if (!saved || saved.stale) this.plan(id);
		}
	}

	/** Notes which floors' plans changed. */
	changed(changes: readonly { kind: Kind; before?: AnyItem; after?: AnyItem }[]): void {
		for (const { kind, before, after } of changes) {
			if (!PLAN_KINDS.includes(kind)) continue;
			for (const item of [before, after]) {
				if (!item) continue;
				this.plan(item.kind === 'floor' ? item.id : (item.fields as { floor: string }).floor);
			}
		}
	}

	plan(floor: string): void {
		this.busy.set(floor, true);
		clearTimeout(this.#timers.get(floor));
		this.#timers.set(
			floor,
			setTimeout(() => this.#work(floor), SETTLE_MS)
		);
	}

	#work(floor: string): void {
		const item = this.#venue.get('floor', floor);
		if (!item) {
			this.busy.delete(floor);
			return;
		}
		if (!this.#worker) {
			this.#worker = new Worker(new URL('./walkable/worker.ts', import.meta.url), {
				type: 'module'
			});
			this.#worker.addEventListener('message', (e: MessageEvent<Done>) => this.#done(e.data));
		}
		const n = ++this.#n;
		this.#latest.set(floor, n);
		this.#floorOf.set(n, floor);
		this.#worker.postMessage({ n, plan: planOf(this.#venue, item) } satisfies Job);
	}

	#done({ n, walkable }: Done): void {
		const floor = this.#floorOf.get(n)!;
		this.#floorOf.delete(n);
		if (this.#latest.get(floor) !== n) return;
		this.shown.set(floor, walkable.grid);
		this.leaks.set(floor, walkable.leaks);
		if (this.#editor) void this.#save(floor, n, walkable.grid);
		else this.busy.delete(floor);
	}

	async #save(floor: string, n: number, grid: Grid['grid']): Promise<void> {
		// Saved areas carry the revision they are of, so the edits behind them must be saved first.
		if (this.#venue.waiting > 0 || this.#venue.link !== 'live') {
			setTimeout(() => {
				if (this.#latest.get(floor) === n) void this.#save(floor, n, grid);
			}, SETTLE_MS);
			return;
		}
		try {
			await this.#api.saveGrid(floor, this.#venue.rev, grid);
		} catch {
			// Someone saved newer ones, or the connection is gone; either way they get checked again.
		}
		if (this.#latest.get(floor) === n) this.busy.delete(floor);
	}

	close(): void {
		for (const t of this.#timers.values()) clearTimeout(t);
		this.#latest.clear();
		this.#worker?.terminate();
		this.#worker = null;
	}
}
