/* eslint-disable svelte/prefer-svelte-reactivity -- every map is replaced whole, or is bookkeeping nothing renders */
import {
	MAX_EDITS,
	type Actor,
	type AnyItem,
	type Batch,
	type Change,
	type Clash,
	type Edit,
	type Grid,
	type Item,
	type Kind,
	type Known,
	type LiveMessage,
	type PageMessage,
	type Present,
	type Reading,
	type Spot
} from '@mybicocca/lab-server/protocol';
import { ApiError, type BuildingApi } from '#lib/api.ts';
import { byLogin, nameIn } from '#lib/people/crowd.ts';
import { edited, keyOf, replay, reversed, stepOf, type Step } from './edits.ts';

type Items = { readonly [K in Kind]: ReadonlyMap<string, Item<K>> };

/** `barred`: this person may not see the map. */
export type Link = 'loading' | 'live' | 'offline' | 'signed-out' | 'barred';

const KINDS: Kind[] = ['floor', 'line', 'area', 'room', 'beacon', 'checkpoint', 'route', 'phone'];
const RETRY_MS = [1000, 2000, 5000, 10_000, 30_000];
const PING_MS = 30_000;
const UNDO_STEPS = 200;
/** Others see where this person went this much later, however fast the map moves. */
const SPOT_MS = 400;
const CHANGED_SINCE = 'Part of this has been changed again since, so that part was left alone.';

const nothing = () => Object.fromEntries(KINDS.map((k) => [k, new Map()])) as unknown as Items;

/**
 * This browser's copy of a building, kept up to date by the server. Edits show at once, are sent one
 * batch after another, and wait here while the server can't be reached.
 */
export class Venue {
	items = $state.raw<Items>(nothing());
	link = $state<Link>('loading');
	/** Batches the server hasn't confirmed yet. */
	waiting = $state(0);
	/** The fields of each item that the server hasn't confirmed yet, by the item's key. */
	unsaved = $state.raw<ReadonlyMap<string, ReadonlySet<string>>>(new Map());
	/** Everyone with the web Lab open and every connected phone, this browser's person included. */
	people = $state.raw<Present[]>([]);
	/** Everyone by login. A new map whenever a profile, or the list of people, changed. */
	profiles = $state.raw<ReadonlyMap<string, Known>>(new Map());
	/** Who this person is to the server and what they may do; unknown until connected. */
	you = $state.raw<Pick<Actor, 'id' | 'rights'>>();
	clashes = $state.raw<Clash[]>([]);
	readings = $state.raw<ReadonlyMap<string, Reading>>(new Map());
	grids = $state.raw<ReadonlyMap<string, Grid>>(new Map());
	/** Counts up whenever a recording is added, edited or removed. */
	recordings = $state(0);
	/** Something the person should know, until they dismiss it. */
	notice = $state<string>();
	/** Whether a change was refused because this person may no longer make it. */
	refused = false;
	canUndo = $state(false);
	canRedo = $state(false);
	/** Told which items changed, by anyone. */
	onchange:
		((changed: readonly { kind: Kind; before?: AnyItem; after?: AnyItem }[]) => void) | null = null;

	readonly #api: BuildingApi;
	/** As the server last said, without this browser's unsent edits. */
	readonly #known = new Map<string, AnyItem>();
	#rev = 0;
	readonly #pending: Batch[] = [];
	#sending = false;
	readonly #undo: Step[][] = [];
	readonly #redo: Step[][] = [];
	#socket: WebSocket | null = null;
	#failures = 0;
	#spot: Spot | null = null;
	#spotTimer: ReturnType<typeof setTimeout> | undefined;
	#timers = new Set<ReturnType<typeof setTimeout>>();
	#closed = false;

	constructor(api: BuildingApi) {
		this.#api = api;
	}

	/** The newest revision everything here is up to. */
	get rev(): number {
		return this.#rev;
	}

	get<K extends Kind>(kind: K, id: string): Item<K> | undefined {
		return this.items[kind].get(id) as Item<K> | undefined;
	}

	find(key: string): AnyItem | undefined {
		const cut = key.indexOf(' ');
		return this.get(key.slice(0, cut) as Kind, key.slice(cut + 1)) as AnyItem | undefined;
	}

	/** What to call the person with this login; the names of phones stay as they are. */
	nameOf(who: string): string {
		return nameIn(this.profiles, who);
	}

	/** Lets the others see where on the map this person is; null while they are on another page. */
	moveTo(spot: Spot | null): void {
		if (JSON.stringify(spot) === JSON.stringify(this.#spot)) return;
		this.#spot = spot;
		this.#spotTimer ??= setTimeout(() => {
			this.#spotTimer = undefined;
			this.#saySpot();
		}, SPOT_MS);
	}

	#saySpot(): void {
		if (this.link !== 'live') return;
		this.#socket?.send(JSON.stringify({ type: 'at', at: this.#spot } satisfies PageMessage));
	}

	open(): void {
		this.#closed = false;
		void this.#connect();
	}

	close(): void {
		this.#closed = true;
		for (const t of this.#timers) clearTimeout(t);
		this.#timers.clear();
		clearTimeout(this.#spotTimer);
		this.#spotTimer = undefined;
		this.#socket?.close();
		this.#socket = null;
	}

	/** Applies edits as one step that undo takes back. */
	edit(edits: Edit[]): void {
		const steps = this.#do(edits);
		if (steps.length === 0) return;
		this.#undo.push(steps);
		if (this.#undo.length > UNDO_STEPS) this.#undo.shift();
		this.#redo.length = 0;
		this.#countUndo();
	}

	undo(): void {
		this.#travel(this.#undo, this.#redo);
	}

	redo(): void {
		this.#travel(this.#redo, this.#undo);
	}

	/** Takes back changes from the history (newest first), whoever made them. */
	putBack(changes: readonly Change[]): void {
		const { edits, kept } = replay(reversed(changes.toReversed()), (key) => this.find(key));
		this.edit(edits);
		if (edits.length === 0) this.notice = 'All of this has been changed again since.';
		else if (kept) this.notice = CHANGED_SINCE;
	}

	#travel(from: Step[][], to: Step[][]): void {
		const steps = from.pop();
		if (!steps) return;
		const { edits, kept } = replay(reversed(steps), (key) => this.find(key));
		const done = this.#do(edits);
		if (done.length > 0) to.push(done);
		if (kept) this.notice = CHANGED_SINCE;
		this.#countUndo();
	}

	#countUndo(): void {
		this.canUndo = this.#undo.length > 0;
		this.canRedo = this.#redo.length > 0;
	}

	#do(edits: Edit[]): Step[] {
		const steps: Step[] = [];
		const now = new Map<string, AnyItem | undefined>();
		for (const edit of edits) {
			const key = keyOf(edit);
			const item = now.has(key) ? now.get(key) : this.find(key);
			const step = stepOf(item, edit);
			if (!step) continue;
			steps.push(step);
			now.set(key, edited(item, edit));
		}
		if (steps.length === 0) return steps;
		for (let i = 0; i < edits.length; i += MAX_EDITS) {
			const part = edits.slice(i, i + MAX_EDITS);
			this.#pending.push({ id: crypto.randomUUID(), base: this.#rev, edits: part });
		}
		this.#countWaiting();
		this.#refresh(edits.map(keyOf));
		void this.#send();
		return steps;
	}

	#countWaiting(): void {
		const unsaved = new Map<string, Set<string>>();
		for (const { edits } of this.#pending)
			for (const edit of edits) {
				const key = keyOf(edit);
				const fields = unsaved.get(key) ?? new Set();
				if (edit.op === 'set') for (const field of Object.keys(edit.fields)) fields.add(field);
				unsaved.set(key, fields);
			}
		this.unsaved = unsaved;
		this.waiting = this.#pending.length;
	}

	/** Shows the given items as the server knows them, with the unsent edits on top. */
	#refresh(keys: Iterable<string>): void {
		const wanted = new Set(keys);
		const next = new Map<string, AnyItem | undefined>();
		for (const key of wanted) {
			const known = this.#known.get(key);
			next.set(key, known?.deleted ? undefined : known);
		}
		for (const { edits } of this.#pending)
			for (const edit of edits) {
				const key = keyOf(edit);
				if (wanted.has(key)) next.set(key, edited(next.get(key), edit));
			}
		const changed: { kind: Kind; before?: AnyItem; after?: AnyItem }[] = [];
		const copies: Partial<Record<Kind, Map<string, AnyItem>>> = {};
		for (const [key, after] of next) {
			const cut = key.indexOf(' ');
			const kind = key.slice(0, cut) as Kind;
			const id = key.slice(cut + 1);
			const before = this.find(key);
			if (!before && !after) continue;
			copies[kind] ??= new Map(this.items[kind] as ReadonlyMap<string, AnyItem>);
			if (after) copies[kind].set(id, after);
			else copies[kind].delete(id);
			changed.push({ kind, before, after });
		}
		if (changed.length === 0) return;
		this.items = { ...this.items, ...copies } as Items;
		this.onchange?.(changed);
	}

	#learn(items: readonly AnyItem[]): void {
		const keys: string[] = [];
		for (const item of items) {
			const key = keyOf(item);
			const known = this.#known.get(key);
			if (known && known.rev > item.rev) continue;
			this.#known.set(key, item);
			keys.push(key);
		}
		this.#refresh(keys);
	}

	async #send(): Promise<void> {
		if (this.#sending) return;
		this.#sending = true;
		try {
			while (this.#pending.length > 0 && !this.#closed) {
				const batch = this.#pending[0];
				try {
					const result = await this.#api.change(batch);
					this.#pending.shift();
					this.#learn(result.items);
					this.#addClashes(result.clashes);
				} catch (e) {
					if (!(e instanceof ApiError)) throw e;
					if (e.status === 401) {
						this.link = 'signed-out';
						return;
					}
					if (e.status === 0 || e.status >= 500 || e.status === 429) {
						this.#later(() => void this.#send());
						return;
					}
					this.#pending.shift();
					this.refused ||= e.status === 403;
					this.notice = `A change was refused and taken back: ${e.message}.`;
				}
				this.#refresh(batch.edits.map(keyOf));
				this.#countWaiting();
			}
		} finally {
			this.#sending = false;
		}
	}

	#later(what: () => void): void {
		const wait = RETRY_MS[Math.min(this.#failures++, RETRY_MS.length - 1)];
		const timer = setTimeout(() => {
			this.#timers.delete(timer);
			if (!this.#closed) what();
		}, wait);
		this.#timers.add(timer);
	}

	async #connect(): Promise<void> {
		try {
			await this.#catchUp();
			const [profiles, grids, readings, clashes] = await Promise.all([
				this.#api.profiles(),
				this.#api.grids(),
				this.#api.readings(),
				this.#api.clashes()
			]);
			this.profiles = byLogin(profiles);
			this.grids = new Map(grids.map((g) => [g.floor, g]));
			this.readings = new Map(readings.map((r) => [r.beacon, r]));
			this.clashes = clashes;
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			this.link = e.status === 401 ? 'signed-out' : e.status === 403 ? 'barred' : 'offline';
			if (this.link === 'offline') this.#later(() => void this.#connect());
			return;
		}
		if (this.#closed) return;
		const socket = this.#api.live();
		this.#socket = socket;
		let answered = true;
		const ping = setInterval(() => {
			if (!answered) return socket.close();
			answered = false;
			socket.send('ping');
		}, PING_MS);
		socket.addEventListener('message', (event) => {
			answered = true;
			if (event.data !== 'pong') this.#hear(JSON.parse(event.data) as LiveMessage);
		});
		socket.addEventListener('close', () => {
			clearInterval(ping);
			if (this.#closed || this.#socket !== socket) return;
			this.link = 'offline';
			this.#later(() => void this.#connect());
		});
	}

	async #catchUp(): Promise<void> {
		const snapshot = await this.#api.snapshot(this.#rev);
		this.#learn(snapshot.items);
		this.#rev = Math.max(this.#rev, snapshot.rev);
	}

	#hear(message: LiveMessage): void {
		switch (message.type) {
			case 'hello':
				this.link = 'live';
				this.#failures = 0;
				this.people = message.people;
				this.you = message;
				if (this.#spot) this.#saySpot();
				if (message.rev > this.#rev) void this.#catchUp().catch(() => this.#socket?.close());
				void this.#send();
				return;
			case 'changes':
				this.#learn(message.items);
				this.#rev = Math.max(this.#rev, message.rev);
				this.#addClashes(message.clashes);
				return;
			case 'refresh':
				void this.#catchUp().catch(() => this.#socket?.close());
				return;
			case 'you':
				this.you = message;
				return;
			case 'people':
				this.people = message.people;
				return;
			case 'at':
				this.people = this.people.map((p) => (p.id === message.id ? { ...p, at: message.at } : p));
				return;
			case 'profiles':
				void this.#api
					.profiles()
					.then((all) => (this.profiles = byLogin(all)))
					.catch(() => this.#socket?.close());
				return;
			case 'readings':
				this.readings = new Map([
					...this.readings,
					...message.readings.map((r) => [r.beacon, r] as const)
				]);
				return;
			case 'grid':
				void this.#api
					.grids()
					.then((grids) => (this.grids = new Map(grids.map((g) => [g.floor, g]))))
					.catch(() => this.#socket?.close());
				return;
			case 'recordings':
				this.recordings++;
		}
	}

	#addClashes(clashes: readonly Clash[]): void {
		const fresh = clashes.filter((c) => !this.clashes.some((k) => k.n === c.n));
		if (fresh.length > 0) this.clashes = [...fresh, ...this.clashes];
	}

	/** Closes a clash, first putting the overwritten value back if asked to. */
	settle(clash: Clash, restore: boolean): void {
		const { kind, id, field, lostValue } = clash;
		if (restore) {
			if (field !== null) this.edit([{ op: 'set', kind, id, fields: { [field]: lostValue } }]);
			else if (lostValue === null) this.edit([{ op: 'delete', kind, id }]);
			else this.edit([{ op: 'set', kind, id, fields: lostValue as Record<string, unknown> }]);
		}
		this.clashes = this.clashes.filter((c) => c.n !== clash.n);
		this.#api.settleClash(clash.n).catch(() => {
			this.notice = "The clash couldn't be closed on the server; it will show again.";
		});
	}
}
