import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type {
	AnyItem,
	Batch,
	BatchResult,
	Change,
	Clash,
	Edit,
	Grid,
	Snapshot
} from '../src/protocol.ts';
import { DEVICE_RIGHTS } from '../src/rights.ts';
import { EDITOR, OTHER_EDITOR, Server } from './server.ts';

const examples = JSON.parse(readFileSync(new URL('./examples.json', import.meta.url), 'utf8'));
const DATA = '/lab/api/U14';

let server: Server;
let n = 0;
const newId = () => `batch-${++n}`;

beforeAll(async () => {
	server = await Server.start();
});
afterAll(() => server.stop());

async function get<T>(path: string): Promise<T> {
	const response = await server.as(EDITOR, 'GET', DATA + path);
	expect(response.status).toBe(200);
	return (await response.json()) as T;
}

async function send(
	edits: Batch['edits'],
	options: { by?: string; base?: number; id?: string } = {}
): Promise<BatchResult> {
	const base = options.base ?? (await get<Snapshot>('/snapshot')).rev;
	const response = await server.as(options.by ?? EDITOR, 'POST', `${DATA}/changes`, {
		id: options.id ?? newId(),
		base,
		edits
	});
	const body = (await response.json()) as BatchResult & { error?: string };
	expect(body.error).toBeUndefined();
	return body;
}

const checkpoint = (id: string, fields: Record<string, unknown> = {}) => ({
	op: 'set' as const,
	kind: 'checkpoint' as const,
	id,
	fields: { name: id, floor: '1', x: 1, y: 2, ...fields }
});
const change = (id: string, fields: Record<string, unknown>) => ({
	op: 'set' as const,
	kind: 'checkpoint' as const,
	id,
	fields
});
const fieldsOf = (s: Snapshot, id: string) => s.items.find((i) => i.id === id)?.fields;

test('a snapshot can hold only some kinds', async () => {
	await send([
		checkpoint('some'),
		{ op: 'set', kind: 'beacon', id: 'some-beacon', fields: { label: 'B', status: 'mounted' } }
	]);
	const { items } = await get<Snapshot>('/snapshot?kinds=beacon,floor');
	expect(items).toContainEqual(expect.objectContaining({ id: 'some-beacon' }));
	expect(items.filter((i) => i.kind !== 'beacon' && i.kind !== 'floor')).toEqual([]);
	const wrong = await server.as(EDITOR, 'GET', `${DATA}/snapshot?kinds=beacon,secret`);
	expect(wrong.status).toBe(400);
});

test('a small drawing gets only the walls', async () => {
	const line = (id: string, layer: string): Edit => ({
		op: 'set',
		kind: 'line',
		id,
		fields: { floor: '1', layer, points: [0, 0, 1, 1] }
	});
	await send([line('some-wall', 'walls'), line('some-door', 'openings')]);
	const { items } = await get<Snapshot>('/snapshot?kinds=line,beacon&layer=walls');
	const ids = items.map((i) => i.id);
	expect(ids).toContain('some-wall');
	expect(ids).toContain('some-beacon');
	expect(ids).not.toContain('some-door');
});

test('the examples in the protocol document are accepted as they are', async () => {
	const fresh = await Server.start();
	try {
		for (const batch of [examples.batch, examples.nextBatch]) {
			const response = await fresh.as(EDITOR, 'POST', `${DATA}/changes`, batch);
			expect(await response.json()).toMatchObject({ repeated: false, clashes: [] });
		}
		const snapshot = (await (await fresh.as(EDITOR, 'GET', `${DATA}/snapshot`)).json()) as Snapshot;
		expect(snapshot.rev).toBe(2);
		expect(snapshot.items.map((i) => i.kind).sort()).toEqual(
			['area', 'beacon', 'checkpoint', 'floor', 'line', 'room', 'route'].sort()
		);
		expect((await fresh.as(EDITOR, 'POST', `${DATA}/readings`, examples.readings)).status).toBe(
			200
		);
		expect((await fresh.as(EDITOR, 'PUT', `${DATA}/grids/1`, examples.grid)).status).toBe(200);
	} finally {
		await fresh.stop();
	}
});

describe('changes', () => {
	test('a batch sent twice is applied once', async () => {
		const id = newId();
		const first = await send([checkpoint('twice')], { id });
		const again = await send([checkpoint('twice')], { id, base: first.rev - 1 });
		expect(first.repeated).toBe(false);
		expect(again).toMatchObject({ repeated: true, rev: first.rev, changes: [] });
		expect(again.items).toEqual(first.items);
	});

	test('one bad edit refuses the whole batch and names itself', async () => {
		const before = (await get<Snapshot>('/snapshot')).rev;
		for (const bad of [
			change('atomic', { x: 'left' }),
			change('atomic', { colour: 'red' }),
			change('never-made', { x: 1 })
		]) {
			const response = await server.as(EDITOR, 'POST', `${DATA}/changes`, {
				id: newId(),
				base: before,
				edits: [checkpoint('atomic'), bad]
			});
			expect(response.status).toBe(400);
			expect(await response.json()).toMatchObject({ edit: 1, error: expect.any(String) });
		}
		const after = await get<Snapshot>('/snapshot');
		expect(after.rev).toBe(before);
		expect(fieldsOf(after, 'atomic')).toBeUndefined();
	});

	test('different fields of one item both survive', async () => {
		const { rev: base } = await send([checkpoint('both')]);
		await send([change('both', { x: 10 })], { base });
		const second = await send([change('both', { y: 20 })], { base, by: OTHER_EDITOR });
		expect(second.clashes).toEqual([]);
		expect(fieldsOf(await get('/snapshot'), 'both')).toMatchObject({ x: 10, y: 20 });
	});

	test('on the same field the later one wins and the other value is kept as a clash', async () => {
		const { rev: base } = await send([checkpoint('clash')]);
		await send([change('clash', { x: 10 })], { base });
		const second = await send([change('clash', { x: 11 })], { base, by: OTHER_EDITOR });
		const expected = {
			id: 'clash',
			field: 'x',
			lostValue: 10,
			lostBy: EDITOR,
			keptValue: 11,
			keptBy: OTHER_EDITOR
		};
		expect(second.clashes).toMatchObject([expected]);
		const [clash] = await get<Clash[]>('/clashes');
		expect(clash).toMatchObject(expected);
		await server.as(EDITOR, 'DELETE', `${DATA}/clashes/${clash.n}`);
		expect(await get<Clash[]>('/clashes')).toEqual([]);
	});

	test("one's own earlier edits and equal values are no clash", async () => {
		const { rev: base } = await send([checkpoint('own')]);
		await send([change('own', { x: 10 })], { base });
		expect((await send([change('own', { x: 11 })], { base })).clashes).toEqual([]);
		const same = await send([change('own', { x: 11 })], { base, by: OTHER_EDITOR });
		expect(same).toMatchObject({ clashes: [], changes: [] });
	});

	test('editing something deleted meanwhile brings it back, as a clash', async () => {
		const { rev: base } = await send([checkpoint('gone')]);
		await send([{ op: 'delete', kind: 'checkpoint', id: 'gone' }], { base });
		const edit = await send([change('gone', { x: 5 })], { base, by: OTHER_EDITOR });
		expect(edit.clashes).toMatchObject([{ id: 'gone', field: null, lostValue: null }]);
		expect(fieldsOf(await get('/snapshot'), 'gone')).toMatchObject({ name: 'gone', x: 5, y: 2 });
	});

	test('null clears an optional field and is refused for a needed one', async () => {
		await send([checkpoint('cleared', { description: 'by the door' })]);
		await send([change('cleared', { description: null })]);
		expect(fieldsOf(await get('/snapshot'), 'cleared')).not.toHaveProperty('description');
		const response = await server.as(EDITOR, 'POST', `${DATA}/changes`, {
			id: newId(),
			base: 0,
			edits: [change('cleared', { name: null })]
		});
		expect(response.status).toBe(400);
	});

	test('buildings are kept apart', async () => {
		await send([checkpoint('only-u14')]);
		const other = await server.as(EDITOR, 'GET', '/lab/api/U7/snapshot');
		expect(await other.json()).toEqual({ building: 'U7', rev: 0, items: [] });
		expect((await server.as(EDITOR, 'GET', '/lab/api/U99/snapshot')).status).toBe(404);
	});
});

describe('the past', () => {
	const byId = (items: AnyItem[]) =>
		Object.fromEntries(items.map((i) => [`${i.kind} ${i.id}`, i.fields]));

	test('a snapshot since a revision holds what changed after it, deletions included', async () => {
		const { rev } = await send([checkpoint('s1'), checkpoint('s2'), checkpoint('s3')]);
		await send([change('s1', { x: 3 }), { op: 'delete', kind: 'checkpoint', id: 's2' }]);
		const { items } = await get<Snapshot>(`/snapshot?since=${rev}`);
		expect(items.map((i) => [i.id, i.deleted ?? false])).toEqual([
			['s1', false],
			['s2', true]
		]);
	});

	test('any earlier revision can be rebuilt exactly', async () => {
		const states: Snapshot[] = [];
		const steps: Batch['edits'][] = [
			[checkpoint('p1'), checkpoint('p2', { description: 'first' })],
			[change('p1', { x: 7 }), change('p1', { x: 8, y: 9 })],
			[{ op: 'delete', kind: 'checkpoint', id: 'p1' }, change('p2', { description: null })],
			[change('p1', { x: 1 }), change('p2', { measured: true })],
			[{ op: 'delete', kind: 'checkpoint', id: 'p2' }]
		];
		for (const edits of steps) {
			await send(edits);
			states.push(await get<Snapshot>('/snapshot'));
		}
		for (const state of states) {
			const rebuilt = await get<Snapshot>(`/snapshot?at=${state.rev}`);
			expect(byId(rebuilt.items)).toEqual(byId(state.items));
		}
	});

	test("an item's history says who changed what, newest first", async () => {
		await send([checkpoint('h')]);
		await send([change('h', { x: 4 })], { by: OTHER_EDITOR });
		const history = await get<Change[]>('/history?kind=checkpoint&id=h');
		expect(history).toMatchObject([
			{ by: OTHER_EDITOR, before: { x: 1 }, after: { x: 4 } },
			{ by: EDITOR, before: null, after: { name: 'h', x: 1 } }
		]);
	});
});

describe('walkable areas', () => {
	const floor = {
		op: 'set' as const,
		kind: 'floor' as const,
		id: 'T',
		fields: { level: 0, bounds: [0, 0, 5, 5] }
	};
	const line = (points: number[]) => ({
		op: 'set' as const,
		kind: 'line' as const,
		id: 'wall-t',
		fields: { floor: 'T', layer: 'walls', points }
	});
	const save = (planRev: number, body: unknown = examples.grid.grid) =>
		server.as(EDITOR, 'PUT', `${DATA}/grids/T`, { planRev, grid: body });
	const grid = async () => (await get<Grid[]>('/grids')).find((g) => g.floor === 'T');

	test('they go out of date when their floor changes, and only then', async () => {
		const { rev } = await send([floor, line([0, 0, 5, 0])]);
		expect((await save(rev)).status).toBe(200);
		expect(await grid()).toMatchObject({ planRev: rev, stale: false });
		await send([checkpoint('on-t', { floor: 'T' })]);
		expect(await grid()).toMatchObject({ stale: false });
		await send([line([0, 0, 4, 0])]);
		expect(await grid()).toMatchObject({ planRev: rev, stale: true });
	});

	test('older or made-up ones are refused', async () => {
		const { rev } = await send([line([0, 0, 3, 0])]);
		expect((await save(rev)).status).toBe(200);
		expect((await save(rev - 1)).status).toBe(409);
		expect((await save(rev + 5)).status).toBe(409);
		expect((await save(rev, { ...examples.grid.grid, rows: ['3x'] })).status).toBe(400);
	});
});

test('readings keep the newest and stay out of the history', async () => {
	const before = (await get<Snapshot>('/snapshot')).rev;
	const reading = (seenAtMs: number, battMv: number) =>
		server.as(EDITOR, 'POST', `${DATA}/readings`, [{ beacon: 'r1', seenAtMs, battMv }]);
	await reading(2000, 2900);
	await reading(1000, 3100);
	expect(await get('/readings')).toMatchObject([{ beacon: 'r1', battMv: 2900, seenAtMs: 2000 }]);
	expect((await get<Snapshot>('/snapshot')).rev).toBe(before);
});

describe('live updates', () => {
	let phone: { token: string; id: string };
	beforeEach(async () => {
		phone = await server.pairPhone();
	});

	async function listen() {
		const response = await server.raw(`https://lab-api.example.org${DATA}/live`, {
			headers: { Upgrade: 'websocket', Authorization: `Bearer ${phone.token}` }
		});
		const socket = response.webSocket!;
		const messages: Record<string, unknown>[] = [];
		socket.addEventListener('message', (e) => messages.push(JSON.parse(String(e.data))));
		socket.accept();
		const next = (type: string) =>
			expect.poll(() => messages.find((m) => m.type === type), { timeout: 5000 });
		return { socket, messages, next };
	}

	test('a change reaches everyone connected', async () => {
		const live = await listen();
		await live.next('hello').toMatchObject({ people: [{ kind: 'device', name: 'Phone A1' }] });
		const { rev } = await send([checkpoint('live')]);
		await live.next('changes').toMatchObject({ rev, by: EDITOR, items: [{ id: 'live' }] });
		live.socket.close();
	});

	test('a big change only says to fetch it', async () => {
		const live = await listen();
		await live.next('hello').toBeTruthy();
		const { rev } = await send(Array.from({ length: 400 }, (_, i) => checkpoint(`many-${i}`)));
		await live.next('refresh').toEqual({ type: 'refresh', rev });
		live.socket.close();
	});

	test('a removed phone hears nothing more, while the others do', async () => {
		const removed = await listen();
		await removed.next('hello').toBeTruthy();
		await server.as(EDITOR, 'DELETE', `/lab/api/devices/${phone.id}`);
		phone = await server.pairPhone('Phone A2');
		const other = await listen();
		await other.next('hello').toEqual({
			type: 'hello',
			rev: expect.any(Number),
			people: [{ kind: 'device', id: phone.id, name: 'Phone A2', at: null }],
			id: phone.id,
			rights: DEVICE_RIGHTS
		});
		await send([checkpoint('after-removal')]);
		await other.next('changes').toMatchObject({ items: [{ id: 'after-removal' }] });
		expect(removed.messages.map((m) => m.type)).not.toContain('changes');
		other.socket.close();
	});
});
