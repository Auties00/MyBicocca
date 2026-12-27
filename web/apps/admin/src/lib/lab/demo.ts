import type {
	AnyItem,
	Batch,
	Change,
	Clash,
	Grid,
	Item,
	LiveMessage,
	Present,
	Profile,
	Reading,
	Recording
} from '@mybicocca/lab-server/protocol';
import type { BuildingApi } from './api.ts';
import { edited, keyOf, stepOf } from './edits.ts';
import { Editor, type Tool } from './editor.svelte.ts';
import type { Lab } from './lab.ts';
import { WalkableAreas } from './plan.svelte.ts';
import { Venue } from './venue.svelte.ts';

const NOW = Date.UTC(2026, 11, 26, 10, 30);
const MINUTE = 60_000;

type Made = { [K in AnyItem['kind']]: Omit<Item<K>, 'rev'> }[AnyItem['kind']];

const plan = (floor: string): Made[] => [
	{
		kind: 'line',
		id: `outer-${floor}`,
		fields: { floor, layer: 'walls', points: [0, 0, 24, 0, 24, 10, 0, 10, 0, 0] }
	},
	{
		kind: 'line',
		id: `hall-${floor}`,
		fields: { floor, layer: 'walls', points: [0, 4, 6, 4] }
	},
	{
		kind: 'line',
		id: `hall2-${floor}`,
		fields: { floor, layer: 'walls', points: [7, 4, 24, 4] }
	},
	{
		kind: 'line',
		id: `side-${floor}`,
		fields: { floor, layer: 'walls', points: [12, 4, 12, 10] }
	},
	{
		kind: 'line',
		id: `door-${floor}`,
		fields: { floor, layer: 'openings', points: [6, 4, 6.5, 4.9, 7, 4] }
	},
	...[20, 20.4, 20.8, 21.2].map((x, i): Made => ({
		kind: 'line',
		id: `step${i}-${floor}`,
		fields: { floor, layer: 'stairs', points: [x, 0.4, x, 3.6] }
	})),
	{
		kind: 'room',
		id: `room-${floor}`,
		fields: { floor, number: `${floor}001`, use: 'classroom', x: 4, y: 7 }
	},
	{
		kind: 'room',
		id: `corridor-${floor}`,
		fields: { floor, number: '', use: 'corridor', x: 10, y: 2 }
	}
];

/** An invented two-floor building. */
export const DEMO_ITEMS: AnyItem[] = (
	[
		{ kind: 'floor', id: '1', fields: { level: 1, bounds: [0, 0, 24, 10] } },
		{ kind: 'floor', id: '2', fields: { level: 2, bounds: [0, 0, 24, 10] } },
		...plan('1'),
		...plan('2'),
		{
			kind: 'beacon',
			id: 'b1',
			fields: {
				label: 'B1',
				code: 'DEMO-01',
				broadcastId: 'ed:00000000000000000000:000000000001',
				mac: '02:00:00:00:00:01',
				building: 'Demo',
				floor: '1',
				x: 3,
				y: 3.8,
				z: 2.4,
				wall: 'north',
				place: 'Above the door',
				status: 'mounted',
				txPower: -4,
				intervalMs: 200
			}
		},
		{
			kind: 'beacon',
			id: 'b2',
			fields: {
				label: 'B2',
				broadcastId: 'ed:00000000000000000000:000000000001',
				building: 'Demo',
				floor: '1',
				x: 16,
				y: 3.8,
				status: 'mounted'
			}
		},
		{ kind: 'beacon', id: 'b3', fields: { label: 'B3', building: 'Demo', status: 'spare' } },
		{
			kind: 'checkpoint',
			id: 'c0',
			fields: {
				name: 'CP0',
				floor: '1',
				x: 2,
				y: 2,
				description: 'By the entrance',
				measured: true
			}
		},
		{ kind: 'checkpoint', id: 'c1', fields: { name: 'CP1', floor: '1', x: 18, y: 2 } },
		{ kind: 'checkpoint', id: 'c2', fields: { name: 'CP2', floor: '2', x: 18, y: 2 } },
		{ kind: 'route', id: 'r1', fields: { name: 'R1', checkpoints: ['c0', 'c1', 'c2'] } }
	] satisfies Made[]
).map((item) => ({ ...item, rev: 1 }) as AnyItem);

export const DEMO_READINGS: Reading[] = [
	{ beacon: 'b1', battMv: 2960, tempC: 21, rssi: -67, seenAtMs: NOW - 12 * MINUTE }
];

export const DEMO_CLASHES: Clash[] = [
	{
		n: 1,
		rev: 7,
		atMs: NOW - 5 * MINUTE,
		kind: 'beacon',
		id: 'b1',
		field: 'place',
		lostValue: 'Left of the door',
		lostBy: 'ada@example.org',
		keptValue: 'Above the door',
		keptBy: 'Phone A'
	}
];

export const DEMO_RECORDINGS: Recording[] = [
	{
		id: 'demo-1',
		name: '2026-12-21_1030_R1_1',
		venueRev: 7,
		size: 4_200_000,
		sha256: '0'.repeat(64),
		uploadedAtMs: NOW,
		uploadedBy: 'Phone A',
		setup: { building: 'Demo', test: 'R1' },
		phone: { model: 'Demo Phone' },
		clock: { wall_ms: NOW - 40 * MINUTE }
	}
];

const face = (skin: string, hair: string, ground: string) =>
	`data:image/svg+xml,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="${ground}" d="M0 0h64v64H0z"/><circle cx="32" cy="27" r="16" fill="${hair}"/><circle cx="32" cy="31" r="12" fill="${skin}"/><path fill="${hair}" d="M10 64a22 18 0 0 1 44 0z"/></svg>`
	)}`;

/** Drawn faces, by the hash that stands for each. */
const DEMO_PICTURES: Record<string, string> = {
	ada: face('#e8b48f', '#3b2314', '#cfe3d4'),
	grace: face('#a8714b', '#1b1512', '#f0d9a8')
};

export const DEMO_PROFILES: Profile[] = [
	{ email: 'editor@example.org', name: 'Edith', picture: null },
	{ email: 'ada@example.org', name: 'Ada', picture: 'ada' },
	{ email: 'grace@example.org', name: 'Grace', picture: 'grace' },
	{ email: 'someone.with.a.very.long.address@example.org', name: null, picture: null }
];

export const DEMO_PEOPLE: Present[] = [
	{
		kind: 'person',
		id: 'ada@example.org',
		name: 'ada@example.org',
		at: { floor: '1', x: 16, y: 3.8, item: 'beacon b2' }
	},
	{ kind: 'person', id: 'editor@example.org', name: 'editor@example.org', at: null },
	{ kind: 'device', id: 'a', name: 'Phone A', at: null }
];

/** A server in memory, holding the invented building. */
export function demoApi(clashes: Clash[] = DEMO_CLASHES): BuildingApi {
	const items = new Map(DEMO_ITEMS.map((i) => [keyOf(i), i]));
	const history: Change[] = [];
	const grids = new Map<string, Grid>();
	let rev = 7;
	return {
		profiles: () => Promise.resolve(DEMO_PROFILES),
		pictureUrl: (sha) => DEMO_PICTURES[sha] ?? '',
		snapshot: () => Promise.resolve({ building: 'Demo', rev, items: [...items.values()] }),
		change: ({ edits }: Batch) => {
			rev++;
			const changed: AnyItem[] = [];
			for (const edit of edits) {
				const key = keyOf(edit);
				const step = stepOf(items.get(key), edit);
				if (!step) continue;
				const next = edited(items.get(key), edit);
				history.unshift({ ...step, rev, atMs: Date.now(), by: 'editor@example.org' });
				if (next) items.set(key, { ...next, rev });
				else items.delete(key);
				changed.push(
					next
						? { ...next, rev }
						: ({ ...edit, rev, deleted: true, fields: {} } as unknown as AnyItem)
				);
			}
			return Promise.resolve({ rev, repeated: false, changes: [], items: changed, clashes: [] });
		},
		history: ({ kind, id, before = Infinity, limit }) =>
			Promise.resolve(
				history
					.filter((c) => c.rev < before && (!id || (c.kind === kind && c.id === id)))
					.slice(0, limit)
			),
		clashes: () => Promise.resolve(clashes),
		settleClash: () => Promise.resolve(undefined),
		readings: () => Promise.resolve(DEMO_READINGS),
		grids: () => Promise.resolve([...grids.values()]),
		saveGrid: (floor, planRev, grid) => {
			grids.set(floor, { floor, planRev, stale: false, grid });
			return Promise.resolve(undefined);
		},
		recordings: () => Promise.resolve(DEMO_RECORDINGS),
		removeRecording: () => Promise.resolve(undefined),
		recordingUrl: () => '#',
		photoUrl: () => '',
		putPhoto: () => Promise.resolve(undefined),
		live: () => {
			const socket = new EventTarget() as WebSocket;
			socket.send = () => undefined;
			socket.close = () => undefined;
			setTimeout(() => {
				const hello: LiveMessage = { type: 'hello', rev, people: DEMO_PEOPLE, role: 'editor' };
				socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(hello) }));
			});
			return socket;
		}
	};
}

/** A web Lab on the invented building, for previews. */
export function demoLab(
	select: string[] = [],
	{ readonly = false, tool = 'select' }: { readonly?: boolean; tool?: Tool } = {}
): Lab {
	const api = demoApi();
	const venue = new Venue(api);
	const editor = new Editor();
	const walkable = new WalkableAreas(venue, api, !readonly);
	venue.open();
	editor.pick(tool);
	editor.select(...select);
	const role = readonly ? 'viewer' : 'editor';
	return {
		building: 'Demo',
		me: {
			kind: 'person',
			id: 'editor@example.org',
			name: 'editor@example.org',
			role,
			buildings: ['Demo']
		},
		readonly,
		api,
		venue,
		editor,
		walkable
	};
}
