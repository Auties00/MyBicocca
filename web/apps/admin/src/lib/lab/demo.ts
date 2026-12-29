import type {
	AnyItem,
	Batch,
	Change,
	Clash,
	Device,
	Grid,
	Item,
	Known,
	LiveMessage,
	Person,
	Present,
	Reading,
	Recording
} from '@mybicocca/lab-server/protocol';
import { ApiError, type AccountApi, type BuildingApi } from './api.ts';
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
				code: 'K4M2',
				broadcastId: 'ed:00000000000000000000:000000000001',
				otherIds: ['ib:00000000-0000-0000-0000-000000000000:0:1'],
				slots: ['UID', 'TLM', 'IBEACON'],
				frames: ['ed_uid', 'ed_tlm'],
				batteryResetAtMs: NOW - 30 * 24 * 60 * MINUTE,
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
				code: 'R7TX',
				slots: ['UID'],
				broadcastId: 'ed:00000000000000000000:000000000001',
				building: 'Demo',
				floor: '1',
				x: 16,
				y: 3.8,
				status: 'mounted'
			}
		},
		{
			kind: 'beacon',
			id: 'b3',
			fields: { label: 'B3', code: 'H93V', building: 'Demo', status: 'spare' }
		},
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

const LETTERS = 'ACDEFHJKLMNPRTUVWXY3479';
/** An invented code, as wide as the real ones. */
const codeOf = (n: number) =>
	[7, 11, 13, 17].map((k, i) => LETTERS[(n * k + i * 5) % LETTERS.length]).join('');

/**
 * An invented building as full as the real ones will be: about 300 beacons on five long floors, to see
 * and to measure how the map copes.
 */
export function crowdedItems(): AnyItem[] {
	const floors = ['3', '2', '1', '0', '-1'];
	const made = floors.flatMap((floor, n): Made[] => {
		const line = (id: string, layer: 'walls' | 'openings' | 'stairs', points: number[]): Made => ({
			kind: 'line',
			id: `${id}-${floor}`,
			fields: { floor, layer, points }
		});
		const bays = Array.from({ length: 26 }, (_, i) => 4 * i);
		return [
			{ kind: 'floor', id: floor, fields: { level: 3 - n, bounds: [0, 0, 104, 13] } },
			line('outer', 'walls', [0, 0, 104, 0, 104, 13, 0, 13, 0, 0]),
			...bays.flatMap((x, i): Made[] => [
				line(`s${i}`, 'walls', [x, 0, x, 5, x + 2.6, 5]),
				line(`n${i}`, 'walls', [x, 13, x, 7.6, x + 0.6, 7.6]),
				line(`n2${i}`, 'walls', [x + 1.5, 7.6, x + 4, 7.6]),
				line(`s2${i}`, 'walls', [x + 3.5, 5, x + 4, 5]),
				line(`d${i}`, 'openings', [x + 2.6, 5, x + 2.6, 4.1, x + 3.5, 5]),
				line(`e${i}`, 'openings', [x + 0.6, 7.6, x + 1.5, 8.5, x + 1.5, 7.6]),
				...Array.from({ length: 64 }, (_, k) =>
					line(`w${i}-${k}`, 'openings', [
						x + k / 16,
						k % 2 ? 0 : 13,
						x + k / 16,
						k % 2 ? 0.2 : 12.8
					])
				),
				{
					kind: 'room',
					id: `room-${floor}-${i}`,
					fields: {
						floor,
						number: `${floor === '-1' ? 'S' : floor}${String(i + 1).padStart(2, '0')}`,
						use: 'office',
						x: x + 2,
						y: 2.5
					}
				}
			]),
			...Array.from({ length: 60 }, (_, k): Made => {
				const label = `B${n * 60 + k + 1}`;
				return {
					kind: 'beacon',
					id: label.toLowerCase(),
					fields: {
						label,
						code: codeOf(n * 60 + k),
						slots: [['UID'], ['UID', 'TLM'], ['UID', 'TLM', 'IBEACON', 'URL']][k % 3],
						batteryResetAtMs: k % 4 ? NOW - k * 24 * 24 * 60 * MINUTE : null,
						building: 'Demo',
						floor,
						x: 1.2 + 1.7 * k + ((k * 7) % 5) / 8,
						y: k % 2 ? 7.5 : 5.1,
						status: k % 29 === 11 ? 'missing' : 'mounted'
					}
				};
			}),
			...Array.from({ length: 7 }, (_, k): Made => ({
				kind: 'checkpoint',
				id: `cp${floor}-${k}`,
				fields: { name: `CP${n * 7 + k}`, floor, x: 6 + 15 * k, y: 6.3, measured: k % 3 !== 2 }
			}))
		];
	});
	return made.map((item) => ({ ...item, rev: 1 }) as AnyItem);
}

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

/** Invented walks: visits a few days apart, and among the newest some that say little. */
export function demoRecordings(visits: readonly number[] = [6, 3]): Recording[] {
	const phones = [
		{ label: 'A1', model: 'SM-S928B', os: '16' },
		{ label: 'A2', model: 'Pixel 9 Pro', os: '16' },
		{ label: 'B1', model: 'XQ-DQ54', os: '15' }
	];
	const made = visits.flatMap((many, v) =>
		Array.from({ length: many }, (_, i): Recording => {
			const start = NOW - (4 * v * 24 * 60 + 7 * i) * MINUTE;
			const phone = phones[(i + v) % phones.length];
			const [route, dir, mode] = [`R${1 + (i % 3)}`, i % 2 ? 'back' : 'out', 'hand-low'];
			const test =
				i % 5 === 4
					? 'E8-route=L1-mode=lift'
					: `E5-route=${route}-dir=${dir}-pace=normal-mode=${mode}-layout=1`;
			const stamp = new Date(start).toISOString().slice(0, 16).replaceAll(/[-:]/g, '');
			return {
				id: `demo-${v}-${i}`,
				name: `${stamp.replace('T', '-')}00_${phone.label}_${test}`,
				venueRev: 7,
				size: 1_400_000 + ((i * 7) % 11) * 310_000,
				sha256: '0'.repeat(64),
				uploadedAtMs: start + 9 * MINUTE,
				uploadedBy: `Phone ${phone.label}`,
				durationMs: (38 + ((i * 29) % 120)) * 1000,
				rows: { marks: [5, 2, 0][i % 3], ble: 610 + i * 7, acc: 8400, gyro: 8390, baro: 1050 },
				setup: {
					operator: 'Ada',
					marker: i % 2 ? 'Grace' : '',
					building: 'Demo',
					floor: 1,
					test_id: test,
					carry_mode: mode,
					recording_mode: 'guided',
					notes: i === 1 ? 'The lift was out of order, so I walked round it.' : ''
				},
				phone,
				clock: { wall_ms: start }
			};
		})
	);
	const [, , silent, plain] = made;
	if (silent)
		Object.assign(silent, {
			setup: {},
			phone: {},
			clock: {},
			rows: {},
			venueRev: null,
			durationMs: null
		});
	if (plain) Object.assign(plain, { phone: { model: 'XYZ-123' }, uploadedBy: 'Desk PC' });
	return made;
}

const face = (skin: string, hair: string, ground: string) =>
	`data:image/svg+xml,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="${ground}" d="M0 0h64v64H0z"/><circle cx="32" cy="27" r="16" fill="${hair}"/><circle cx="32" cy="31" r="12" fill="${skin}"/><path fill="${hair}" d="M10 64a22 18 0 0 1 44 0z"/></svg>`
	)}`;

/** Drawn faces, by the hash that stands for each. */
const DRAWN: Record<string, string> = {
	ada: face('#e8b48f', '#3b2314', '#cfe3d4'),
	grace: face('#a8714b', '#1b1512', '#f0d9a8')
};

export const DEMO_PROFILES: Known[] = [
	{ email: 'editor@example.org', name: 'Edith', picture: null },
	{
		email: 'ada@example.org',
		name: 'Ada',
		picture: 'ada',
		logins: ['ada@example.org', 'ada@home.example']
	},
	{ email: 'grace@example.org', name: 'Grace', picture: 'grace' },
	{ email: 'someone.with.a.very.long.address@example.org', name: null, picture: null }
].map((p) => ({ logins: [p.email], ...p }));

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

const DAY = 24 * 60 * MINUTE;

const demoDevices = (): Device[] =>
	(
		[
			['a', 'Phone A', 'SM-S928B', 'editor@example.org', 9, 0.02],
			['b', 'Phone B', 'Pixel 9 Pro', 'ada@example.org', 5, 0.1],
			['pc', 'Desk PC', 'computer', 'grace@example.org', 4, 2],
			['old', 'Old phone', null, 'someone.with.a.very.long.address@example.org', 3, 3],
			['new', 'The blue phone from the drawer in the office', 'XYZ-123', 'ada@example.org', 30, 20]
		] as const
	).map(([id, name, model, pairedBy, paired, seen]) => ({
		id,
		name,
		model,
		pairedBy,
		pairedAtMs: Date.now() - paired * DAY,
		seenAtMs: Date.now() - seen * DAY
	}));

const demoMembers = (): Person[] =>
	DEMO_PROFILES.map((p, i) => ({
		...p,
		role: i < 3 ? 'editor' : 'viewer',
		always: i === 2,
		seenAtMs: Date.now() - i * 1.3 * DAY
	}));

interface DemoOptions {
	items?: AnyItem[];
	clashes?: Clash[];
	readings?: Reading[];
	recordings?: Recording[];
	devices?: Device[];
	/** Everyone who ever signed in. */
	members?: Person[];
	/** Who is connected. */
	people?: Present[];
	/** Never confirms a change, to show what waits to be saved. */
	slow?: boolean;
	readonly?: boolean;
}

/** A server in memory, holding the invented building and the invented people. */
export function demoServer({
	items: given = DEMO_ITEMS,
	clashes = DEMO_CLASHES,
	readings = DEMO_READINGS,
	recordings = demoRecordings(),
	devices = demoDevices(),
	members = demoMembers(),
	people = DEMO_PEOPLE,
	slow = false,
	readonly = false
}: DemoOptions = {}): { api: BuildingApi; account: AccountApi } {
	const pictures = new Map(Object.entries(DRAWN));
	const sockets = new Set<WebSocket>();
	const tell = (message: LiveMessage) =>
		sockets.forEach((s) =>
			s.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }))
		);
	const soon = () => new Promise((done) => setTimeout(done, 300));
	const items = new Map(given.map((i) => [keyOf(i), i]));
	const history: Change[] = [];
	const grids = new Map<string, Grid>();
	let rev = 7;
	const api: BuildingApi = {
		profiles: () =>
			Promise.resolve(
				members.map(({ email, name, picture, logins }) => ({ email, name, picture, logins }))
			),
		pictureUrl: (sha) => pictures.get(sha) ?? '',
		snapshot: () => Promise.resolve({ building: 'Demo', rev, items: [...items.values()] }),
		change: ({ edits }: Batch) => {
			if (slow) return new Promise(() => undefined);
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
		readings: () => Promise.resolve(readings),
		grids: () => Promise.resolve([...grids.values()]),
		saveGrid: (floor, planRev, grid) => {
			grids.set(floor, { floor, planRev, stale: false, grid });
			return Promise.resolve(undefined);
		},
		recordings: () => Promise.resolve(recordings),
		removeRecording: async (id) => {
			await soon();
			recordings = recordings.filter((r) => r.id !== id);
			tell({ type: 'recordings' });
		},
		recordingUrl: () => '#',
		photoUrl: () => '',
		putPhoto: () => Promise.resolve(undefined),
		live: () => {
			const socket = new EventTarget() as WebSocket;
			socket.send = () => undefined;
			socket.close = () => void sockets.delete(socket);
			sockets.add(socket);
			setTimeout(() => {
				const [id, role] = ['editor@example.org', readonly ? 'viewer' : 'editor'] as const;
				const hello: LiveMessage = { type: 'hello', rev, people, id, role };
				socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(hello) }));
			});
			return socket;
		}
	};
	const account: AccountApi = {
		devices: () => Promise.resolve(devices),
		removeDevice: async (id) => {
			await soon();
			devices = devices.filter((d) => d.id !== id);
		},
		people: () => Promise.resolve(members),
		arrange: async ({ order, roles }) => {
			await soon();
			const place = (p: Person) => (order.indexOf(p.email) + 1 || Infinity) - 1;
			members = members
				.map((p) => ({ ...p, role: roles.find((r) => r.email === p.email)?.role ?? p.role }))
				.sort((a, b) => place(a) - place(b));
			tell({ type: 'profiles' });
		},
		saveProfile: async (profile) => {
			await soon();
			members = members.map((p) => (p.email === profile.email ? { ...p, ...profile } : p));
			tell({ type: 'profiles' });
		},
		link: async (email, person) => {
			await soon();
			const from = members.find((p) => p.logins.includes(email))!;
			members = person
				? members
						.filter((p) => p !== from)
						.map((p) =>
							p.email === person
								? {
										...p,
										name: p.name ?? from.name,
										picture: p.picture ?? from.picture,
										role: from.role === 'editor' ? 'editor' : p.role,
										logins: [...p.logins, ...from.logins]
									}
								: p
						)
				: [
						...members.map((p) =>
							p === from ? { ...p, logins: p.logins.filter((l) => l !== email) } : p
						),
						{ ...from, email, name: null, picture: null, logins: [email], role: 'viewer' }
					];
			tell({ type: 'profiles' });
		},
		putPicture: (sha, picture) => {
			pictures.set(sha, URL.createObjectURL(picture));
			return Promise.resolve();
		},
		linkedPicture: async (url) => {
			await soon();
			if (!url.includes('ada')) throw new ApiError(422, 'that address has no picture');
			return (await fetch(DRAWN.ada)).blob();
		},
		/** Some seconds later an invented phone uses it. */
		pairingCode: () => {
			const now = Date.now();
			const phone = { id: `c${now}`, name: 'Phone C', model: 'SM-S918B', seenAtMs: now };
			setTimeout(() => {
				devices = [
					{ ...phone, pairedBy: 'editor@example.org', pairedAtMs: Date.now() },
					...devices
				];
			}, 9000);
			return Promise.resolve({ code: 'K7QMW3XH', endsAtMs: now + 10 * MINUTE });
		}
	};
	return { api, account };
}

export const demoApi = (clashes?: Clash[]) => demoServer({ clashes }).api;

/** A web Lab on the invented building, for previews. */
export function demoLab(
	select: string[] = [],
	{ readonly = false, tool = 'select', ...options }: { tool?: Tool } & DemoOptions = {}
): Lab {
	const { api, account } = demoServer({ ...options, readonly });
	const venue = new Venue(api);
	const editor = new Editor();
	const walkable = new WalkableAreas(venue, api, !readonly);
	venue.open();
	editor.pick(tool);
	editor.select(...select);
	const role = readonly ? 'viewer' : 'editor';
	return {
		building: 'Demo',
		choose: () => undefined,
		me: {
			kind: 'person',
			id: 'editor@example.org',
			name: 'editor@example.org',
			role,
			buildings: ['Demo']
		},
		readonly,
		api,
		account,
		venue,
		editor,
		walkable,
		showProfile: () => undefined
	};
}
