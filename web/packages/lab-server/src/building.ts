import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env.ts';
import { fail, json, readJson } from './http.ts';
import type { Actor, Grid, LiveMessage, Person, Present, RecordingInfo } from './protocol.ts';
import { may } from './rights.ts';
import { isId, isKind, isRecord, parseBatch, parsePageMessage, parseReadings } from './schema.ts';
import { BuildingStore, Refused, type Backup } from './store.ts';

const MAX_BATCH_BYTES = 8 * 1024 * 1024;
const MAX_LIVE_ITEMS = 300;
const MAX_PAGE_MESSAGE = 1024;
const BACKUP_HOUR_UTC = 2;
const DAILY_BACKUPS_KEPT = 60;

/** Set by the Worker after it has checked who is asking. */
export const ACTOR_HEADER = 'X-Lab-Actor';

/** What a connection remembers about whoever is behind it. */
type Attached = Present & { saidAtMs: number };

export const backupPrefix = (building: string) => `backups/${building}/`;

function nextBackup(now: number): number {
	const next = new Date(now);
	next.setUTCHours(BACKUP_HOUR_UTC, 0, 0, 0);
	if (next.getTime() <= now) next.setUTCDate(next.getUTCDate() + 1);
	return next.getTime();
}

/** One building: its data, everyone connected to it, and a backup every day something changed. */
export class LabBuilding extends DurableObject<Env> {
	#store: BuildingStore | undefined;
	#building = '';

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
	}

	override async fetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		const [building, ...path] = url.pathname.split('/').filter(Boolean).slice(2);
		const actor = JSON.parse(decodeURIComponent(request.headers.get(ACTOR_HEADER)!)) as Actor;
		const store = await this.#open(building);
		try {
			return await this.#route(request, url, path, actor, store);
		} catch (e) {
			if (e instanceof Refused) return fail(e.status, e.message, e.edit);
			throw e;
		}
	}

	async #open(building: string): Promise<BuildingStore> {
		if (!this.#store) {
			this.#building = building;
			if ((await this.ctx.storage.get('building')) !== building)
				await this.ctx.storage.put('building', building);
			this.#store = new BuildingStore(this.ctx.storage, building);
		}
		return this.#store;
	}

	async #route(
		request: Request,
		url: URL,
		path: string[],
		actor: Actor,
		store: BuildingStore
	): Promise<Response> {
		const number = (key: string) => {
			const raw = url.searchParams.get(key);
			return raw !== null && /^\d{1,15}$/.test(raw) ? Number(raw) : undefined;
		};
		const [what, id, part] = path;
		switch (`${request.method} ${what}`) {
			case 'GET snapshot': {
				const at = number('at');
				if (at !== undefined) return json(store.snapshotAt(at));
				const kinds = url.searchParams.get('kinds')?.split(',') ?? [];
				if (!kinds.every(isKind)) return fail(400, 'no such kind');
				return json(store.snapshot(number('since') ?? 0, kinds, url.searchParams.get('layer')));
			}
			case 'POST changes': {
				const batch = parseBatch(await readJson(request, MAX_BATCH_BYTES));
				if (!batch.ok) return fail(400, batch.error, batch.edit);
				const result = store.apply(batch.value, actor, Date.now());
				if (!result.repeated) {
					this.#tell(
						result.items.length > MAX_LIVE_ITEMS
							? { type: 'refresh', rev: result.rev }
							: {
									type: 'changes',
									rev: result.rev,
									batch: batch.value.id,
									by: actor.name,
									items: result.items,
									clashes: result.clashes
								}
					);
					await this.#planBackup();
				}
				return json(result);
			}
			case 'GET history': {
				const kind = url.searchParams.get('kind');
				const item = url.searchParams.get('id');
				return json(
					store.history({
						...(isKind(kind) && isId(item) ? { kind, id: item } : {}),
						before: number('before'),
						limit: Math.min(number('limit') ?? 100, 1000)
					})
				);
			}
			case 'GET edited':
				return json(store.edited());
			case 'GET clashes':
				return json(store.clashes());
			case 'DELETE clashes':
				if (!/^\d+$/.test(id ?? '')) return fail(400, 'which clash?');
				store.settleClash(Number(id));
				return json({});
			case 'GET readings':
				return json(store.readings());
			case 'POST readings': {
				const readings = parseReadings(await readJson(request, 1024 * 1024));
				if (!readings.ok) return fail(400, readings.error);
				const news = store.addReadings(readings.value);
				if (news.length > 0) this.#tell({ type: 'readings', readings: news });
				return json({});
			}
			case 'GET grids':
				return json(store.grids());
			case 'PUT grids': {
				const body = await readJson(request, 4 * 1024 * 1024);
				const grid = isRecord(body) ? parseGrid(body.grid) : null;
				if (!isId(id) || !grid || !isRecord(body) || !Number.isSafeInteger(body.planRev))
					return fail(400, 'not walkable areas');
				store.putGrid(id, body.planRev as number, grid);
				this.#tell({ type: 'grid', floor: id });
				await this.#planBackup();
				return json({});
			}
			case 'GET recordings': {
				if (id === undefined) return json(store.recordings());
				const manifest = store.manifest(id);
				return manifest === undefined
					? fail(404, 'no such recording')
					: new Response(manifest, { headers: { 'Content-Type': 'application/json' } });
			}
			case 'PUT recordings': {
				// The Worker has checked the info and that the zip is there.
				if (part !== 'info') return fail(404, 'nothing here');
				const { info, size } = (await request.json()) as { info: RecordingInfo; size: number };
				store.putRecording(id, info, size, actor, Date.now());
				this.#tell({ type: 'recordings' });
				await this.#planBackup();
				return json({});
			}
			case 'DELETE recordings': {
				const name = store.removeRecording(id);
				this.#tell({ type: 'recordings' });
				await this.#planBackup();
				return json({ name });
			}
			case 'POST backups': {
				const name = await this.#backUp(store);
				return json({ name });
			}
			case 'POST restore':
				store.restore((await request.json()) as Backup);
				this.#tell({ type: 'refresh', rev: store.rev });
				return json({ rev: store.rev });
			case 'GET here':
				return json(this.#people());
			case 'GET live':
				return this.#connect(request, actor, store);
			default:
				return fail(404, 'nothing here');
		}
	}

	#connect(request: Request, actor: Actor, store: BuildingStore): Response {
		if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
			return fail(426, 'expected a WebSocket');
		const { 0: client, 1: server } = new WebSocketPair();
		this.ctx.acceptWebSocket(server, [actor.id]);
		const { kind, id, name, rights } = actor;
		server.serializeAttachment({ kind, id, name, at: null, saidAtMs: 0 } satisfies Attached);
		const people = this.#people();
		const hello: LiveMessage = { type: 'hello', rev: store.rev, people, id, rights };
		server.send(JSON.stringify(hello));
		this.#tell({ type: 'people', people });
		return new Response(null, { status: 101, webSocket: client });
	}

	/** Everyone connected, once each: with several pages open, they are where they last moved. */
	#people(leaving?: WebSocket): Present[] {
		const present = this.ctx
			.getWebSockets()
			.filter((ws) => ws !== leaving && ws.readyState === WebSocket.OPEN)
			.map((ws) => ws.deserializeAttachment() as Attached)
			.sort((a, b) => a.saidAtMs - b.saidAtMs)
			.map(({ kind, id, name, at }): Present => ({ kind, id, name, at }));
		return [...new Map(present.map((p) => [p.id, p])).values()].sort((a, b) =>
			a.name.localeCompare(b.name)
		);
	}

	#tell(message: LiveMessage, to = this.ctx.getWebSockets()): void {
		const text = JSON.stringify(message);
		for (const ws of to) {
			try {
				ws.send(text);
			} catch {
				// Already closing; its close event updates the list of people.
			}
		}
	}

	/** Pages only say where they are; changes go through POST, which answers with what became of them. */
	override webSocketMessage(ws: WebSocket, text: string | ArrayBuffer): void {
		if (typeof text !== 'string' || text.length > MAX_PAGE_MESSAGE) return;
		const said = parsePageMessage(text);
		const who = ws.deserializeAttachment() as Attached;
		if (!said || who.kind !== 'person') return;
		ws.serializeAttachment({ ...who, at: said.at, saidAtMs: Date.now() } satisfies Attached);
		const others = this.ctx.getWebSockets().filter((other) => {
			const { kind, id } = other.deserializeAttachment() as Attached;
			return kind === 'person' && id !== who.id;
		});
		this.#tell({ type: 'at', id: who.id, at: said.at }, others);
	}

	override webSocketClose(ws: WebSocket): void {
		this.#tell({ type: 'people', people: this.#people(ws) });
	}

	/** Drops a revoked device's connections. */
	disconnect(deviceId: string): void {
		for (const ws of this.ctx.getWebSockets(deviceId)) ws.close(4401, 'access removed');
	}

	/**
	 * Tells every open page whose it is now and what they may do, by the login it was opened with. The
	 * pages of those who may no longer see the map hear nothing more.
	 */
	tellPeople(people: Person[]): void {
		for (const ws of this.ctx.getWebSockets()) {
			const who = ws.deserializeAttachment() as Attached;
			const now = people.find((p) => who.kind === 'person' && p.logins.includes(who.name));
			if (!now) continue;
			ws.serializeAttachment({ ...who, id: now.email } satisfies Attached);
			this.#tell({ type: 'you', id: now.email, rights: now.rights }, [ws]);
			if (!may(now.rights, 'map', 'view')) ws.close(4403, 'no access to the map');
		}
		this.#tell({ type: 'people', people: this.#people() });
		this.tellProfiles();
	}

	/** Tells every open page to ask again who is who. */
	tellProfiles(): void {
		this.#tell({ type: 'profiles' });
	}

	async #planBackup(): Promise<void> {
		if ((await this.ctx.storage.getAlarm()) === null)
			await this.ctx.storage.setAlarm(nextBackup(Date.now()));
	}

	override async alarm(): Promise<void> {
		const building = await this.ctx.storage.get<string>('building');
		if (building) await this.#backUp(await this.#open(building));
	}

	async #backUp(store: BuildingStore): Promise<string> {
		const now = new Date();
		const prefix = backupPrefix(this.#building);
		const name = `${now.toISOString().slice(0, 19).replaceAll(':', '-')}Z.json.gz`;
		const text = new Response(JSON.stringify(store.backup(now.getTime()))).body!;
		const packed = await new Response(
			text.pipeThrough(new CompressionStream('gzip'))
		).arrayBuffer();
		await this.env.FILES.put(prefix + name, packed);
		await this.#dropOldBackups(prefix);
		return name;
	}

	/** Keeps the newest daily backups, and the first one of every month for good. */
	async #dropOldBackups(prefix: string): Promise<void> {
		const { objects } = await this.env.FILES.list({ prefix });
		const keys = objects.map((o) => o.key).sort();
		const months = new Set<string>();
		const old = keys.slice(0, -DAILY_BACKUPS_KEPT).filter((key) => {
			const month = key.slice(prefix.length, prefix.length + 7);
			if (months.has(month)) return true;
			months.add(month);
			return false;
		});
		if (old.length > 0) await this.env.FILES.delete(old);
	}
}

function parseGrid(v: unknown): Grid['grid'] | null {
	if (!isRecord(v)) return null;
	const { floor, x0, y0, cell, width, rows } = v;
	for (const n of [floor, x0, y0, cell, width])
		if (typeof n !== 'number' || !Number.isFinite(n)) return null;
	if (!Array.isArray(rows) || rows.length > 20_000) return null;
	if (!rows.every((r) => typeof r === 'string' && /^(?:\d+[.crsl])*$/.test(r))) return null;
	return { floor, x0, y0, cell, width, rows } as Grid['grid'];
}
