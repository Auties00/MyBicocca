import type { AnyItem, Batch, BatchResult, LiveMessage } from '@mybicocca/lab-server/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ApiError, type BuildingApi } from './api.ts';
import { demoApi } from './demo.ts';
import { Venue } from './venue.svelte.ts';

const move = (id: string, x: number) =>
	[{ op: 'set', kind: 'checkpoint', id, fields: { x } }] as const satisfies Batch['edits'];

let api: BuildingApi;
let venue: Venue;
let sent: Batch[];
/** What the server does with the next batches; null lets them through. */
let answer: ((batch: Batch) => Promise<BatchResult>) | null;
let say: (message: LiveMessage) => void;

beforeEach(async () => {
	vi.useFakeTimers();
	const demo = demoApi([]);
	sent = [];
	answer = null;
	api = {
		...demo,
		change: (batch) => {
			sent.push(structuredClone(batch));
			return answer ? answer(batch) : demo.change(batch);
		},
		live: () => {
			const socket = demo.live();
			say = (message) =>
				socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
			return socket;
		}
	};
	venue = new Venue(api);
	venue.open();
	await vi.advanceTimersByTimeAsync(10);
});

afterEach(() => {
	venue.close();
	vi.useRealTimers();
});

const x = (id: string) => venue.get('checkpoint', id)?.fields.x;

test('an edit made offline shows at once and is sent again as the same batch', async () => {
	expect(venue.link).toBe('live');
	answer = () => Promise.reject(new ApiError(0, 'offline'));
	venue.edit([...move('c0', 5)]);
	venue.edit([...move('c0', 6)]);
	expect(x('c0')).toBe(6);
	await vi.advanceTimersByTimeAsync(20);
	expect(venue.waiting).toBe(2);

	answer = null;
	await vi.advanceTimersByTimeAsync(60_000);
	expect(venue.waiting).toBe(0);
	expect(x('c0')).toBe(6);
	const ids = sent.map((b) => b.id);
	expect(new Set(ids).size).toBe(2);
	expect(ids.indexOf(ids.at(-1)!)).toBe(ids.length - 1);
	expect(sent.at(-1)!.edits).toEqual(move('c0', 6));
});

test('a refused edit is taken back and explained', async () => {
	answer = () => Promise.reject(new ApiError(400, 'checkpoint.x must be a number'));
	venue.edit([...move('c0', 5)]);
	expect(x('c0')).toBe(5);
	await vi.advanceTimersByTimeAsync(10);
	expect(x('c0')).toBe(2);
	expect(venue.waiting).toBe(0);
	expect(venue.notice).toContain('must be a number');
});

test("someone else's change arrives without undoing an edit still being sent", async () => {
	let finish: () => void = () => undefined;
	answer = (batch) =>
		new Promise((done) => {
			finish = () => void demoApi([]).change(batch).then(done);
		});
	venue.edit([...move('c0', 5)]);
	const theirs: AnyItem = {
		kind: 'checkpoint',
		id: 'c0',
		rev: 8,
		fields: { name: 'CP0', floor: '1', x: 2, y: 9 }
	};
	say({ type: 'changes', rev: 8, batch: 'other', by: 'Phone A', items: [theirs], clashes: [] });
	expect(venue.get('checkpoint', 'c0')?.fields).toMatchObject({ x: 5, y: 9 });
	expect(venue.rev).toBe(8);
	finish();
	await vi.advanceTimersByTimeAsync(10);
	expect(venue.waiting).toBe(0);
});

test('an item deleted elsewhere disappears here', () => {
	const gone = { kind: 'checkpoint', id: 'c1', rev: 9, deleted: true, fields: {} } as unknown;
	say({
		type: 'changes',
		rev: 9,
		batch: 'other',
		by: 'Phone A',
		items: [gone as AnyItem],
		clashes: []
	});
	expect(venue.get('checkpoint', 'c1')).toBeUndefined();
});

test('it is known which fields of which items are still unsaved', async () => {
	answer = () => Promise.reject(new ApiError(0, 'offline'));
	venue.edit([...move('c0', 5)]);
	venue.edit([{ op: 'set', kind: 'checkpoint', id: 'c0', fields: { y: 1 } }]);
	venue.edit([{ op: 'delete', kind: 'checkpoint', id: 'c1' }]);
	await vi.advanceTimersByTimeAsync(20);
	expect([...venue.unsaved].map(([key, fields]) => [key, [...fields]])).toEqual([
		['checkpoint c0', ['x', 'y']],
		['checkpoint c1', []]
	]);

	answer = null;
	await vi.advanceTimersByTimeAsync(60_000);
	expect(venue.unsaved.size).toBe(0);
});
