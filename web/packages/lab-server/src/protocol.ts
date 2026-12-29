/**
 * What the Lab server and its clients (the web Lab, the Lab phones and labtools) say to each other.
 * PROTOCOL.md explains it; `test/examples.json` holds one of each message.
 */

/** Positions are metres in the building's plan frame; floors are plan floor names ("1i", "T", "1"). */
export interface ItemFields {
	/** The drawing's extent and the floor's place in the stack; its id is the floor's name. */
	floor: { level: number; bounds: [number, number, number, number] };
	line: { floor: string; layer: LineLayer; points: number[] };
	/** Overrides the walkable areas worked out from the lines; later areas win over earlier ones. */
	area: { floor: string; use: AreaUse; points: number[]; order: number };
	room: { floor: string; number: string; name?: string | null; use: string; x: number; y: number };
	beacon: {
		label: string;
		code?: string | null;
		/** The ID it broadcasts (`ed:…`, `ib:…`). Two beacons can share one by mistake. */
		broadcastId?: string | null;
		otherIds?: string[] | null;
		mac?: string | null;
		building?: string | null;
		floor?: string | null;
		x?: number | null;
		y?: number | null;
		z?: number | null;
		wall?: string | null;
		place?: string | null;
		status: BeaconStatus;
		txPower?: number | null;
		intervalMs?: number | null;
		slots?: string[] | null;
		frames?: string[] | null;
		photo?: string | null;
		batteryResetAtMs?: number | null;
		createdAtMs?: number | null;
	};
	checkpoint: {
		name: string;
		floor: string;
		x: number;
		y: number;
		description?: string | null;
		temporary?: boolean | null;
		measured?: boolean | null;
	};
	/** `checkpoints` are checkpoint item ids, in walking order. */
	route: { name: string; checkpoints: string[] };
	phone: {
		name: string;
		model?: string | null;
		osVersion?: string | null;
		hasBaro?: boolean | null;
		hasGyro?: boolean | null;
		rtt?: boolean | null;
		notes?: string | null;
	};
}

export type Kind = keyof ItemFields;
export type LineLayer = 'walls' | 'openings' | 'stairs';
export type AreaUse = 'corridor' | 'room' | 'stairs' | 'lift' | 'blocked';
export type BeaconStatus = 'mounted' | 'spare' | 'missing' | 'broken' | 'excluded';

export interface Item<K extends Kind = Kind> {
	kind: K;
	id: string;
	/** The revision that last changed it. */
	rev: number;
	deleted?: true;
	fields: ItemFields[K];
}

export type AnyItem = { [K in Kind]: Item<K> }[Kind];

export type Edit =
	| { op: 'set'; kind: Kind; id: string; fields: Record<string, unknown> }
	| { op: 'delete'; kind: Kind; id: string };

/** Edits applied together or not at all. Sending the same `id` again changes nothing. */
export interface Batch {
	id: string;
	/** The newest revision the client had when it made the edits. */
	base: number;
	edits: Edit[];
}

/** One item before and after a batch. `before` is null if it didn't exist, `after` if it was deleted. */
export interface Change {
	rev: number;
	atMs: number;
	by: string;
	kind: Kind;
	id: string;
	before: Record<string, unknown> | null;
	after: Record<string, unknown> | null;
}

/** An edit that replaced a value someone else had set meanwhile. */
export interface Clash {
	n: number;
	rev: number;
	atMs: number;
	kind: Kind;
	id: string;
	/** Null when one side deleted the item. */
	field: string | null;
	lostValue: unknown;
	lostBy: string;
	keptValue: unknown;
	keptBy: string;
}

export interface Snapshot {
	building: string;
	rev: number;
	/** Deleted items appear only in a snapshot asked for with `since`. */
	items: AnyItem[];
}

export interface BatchResult {
	rev: number;
	/** True if this batch had been applied before. */
	repeated: boolean;
	changes: Change[];
	items: AnyItem[];
	clashes: Clash[];
}

/** What a phone last heard from a beacon. Kept out of the history. */
export interface Reading {
	beacon: string;
	battMv?: number | null;
	tempC?: number | null;
	rssi?: number | null;
	seenAtMs: number;
}

/** Walkable areas of one floor, worked out by the web Lab from the plan as of `planRev`. */
export interface Grid {
	floor: string;
	planRev: number;
	/** True once the plan has changed since. */
	stale: boolean;
	grid: { floor: number; x0: number; y0: number; cell: number; width: number; rows: string[] };
}

/** A recorded walk; its zip is kept beside it. */
export interface Recording {
	id: string;
	/** The session folder's name on the phone. */
	name: string;
	/** The revision of the building's data the walk was recorded with; null if unknown. */
	venueRev: number | null;
	size: number;
	/** Of the zip, in hex. */
	sha256: string;
	uploadedAtMs: number;
	uploadedBy: string;
	/** From its first sensor reading to its last; null if manifest.json doesn't tell. */
	durationMs: number | null;
	/** How many readings there are of each kind, by the names manifest.json has for them. */
	rows: Record<string, number>;
	/** From manifest.json: what was recorded, on which phone and when. */
	setup: Record<string, unknown>;
	phone: Record<string, unknown>;
	clock: Record<string, unknown>;
}

/** Sent after the zip, and again whenever the recording's details are edited on the phone. */
export interface RecordingInfo {
	name: string;
	venueRev: number | null;
	sha256: string;
	/** manifest.json as it is on the phone; newer than the one in the zip after an edit. */
	manifest: string;
}

export type Role = 'editor' | 'viewer';

export interface Actor {
	kind: 'person' | 'device';
	/** A person's main email, whichever they signed in with, or a device's id. */
	id: string;
	/** The email they signed in with, or a device's name. */
	name: string;
	role: Role;
}

/** How someone is shown to the others; the email stands in for a missing name. */
export interface Profile {
	/** Their main one. */
	email: string;
	name: string | null;
	/** The SHA-256 of their picture, a small square image. */
	picture: string | null;
}

export interface Known extends Profile {
	/** Every email they sign in with, the main one first. */
	logins: string[];
}

/** Someone who has opened the web Lab at least once. */
export interface Person extends Known {
	role: Role;
	/** One of their logins is in LAB_EDITORS, so they are an editor whatever anyone chooses here. */
	always: boolean;
	seenAtMs: number;
}

/** Puts people in the given order and changes some roles, all or nothing. */
export interface Arrangement {
	/** Emails; anyone left out comes after these. */
	order: string[];
	roles: { email: string; role: Role }[];
}

/** Makes a login one of someone's, along with any others linked to it, or a person of its own again. */
export interface Link {
	email: string;
	/** The main email of the person who gets it; null to unlink it. */
	person: string | null;
}

/** Where someone is on the map: the middle of what they see, and the key of the item they have open. */
export interface Spot {
	floor: string;
	x: number;
	y: number;
	/** Like "beacon b1". */
	item: string | null;
}

/** Someone with the web Lab open, or a paired phone that is connected. */
export interface Present extends Pick<Actor, 'kind' | 'id' | 'name'> {
	/** Null while they aren't on the map; phones never say. */
	at: Spot | null;
}

/** What an open page tells the server about itself, whenever it changes. */
export interface PageMessage {
	type: 'at';
	at: Spot | null;
}

export interface Device {
	id: string;
	name: string;
	/** What it last said it is, such as "SM-G991B", or "computer"; null if it never said. */
	model: string | null;
	pairedBy: string;
	pairedAtMs: number;
	seenAtMs: number;
}

export type LiveMessage =
	/** `id` and `role` are the listener's own, which may have changed while they were away. */
	| { type: 'hello'; rev: number; people: Present[]; id: string; role: Role }
	/** The same, whenever an editor may have changed either. */
	| { type: 'you'; id: string; role: Role }
	| { type: 'changes'; rev: number; batch: string; by: string; items: AnyItem[]; clashes: Clash[] }
	/** Too many items to send: ask for a snapshot since the last revision you have. */
	| { type: 'refresh'; rev: number }
	| { type: 'people'; people: Present[] }
	/** One person moved on the map. Only other people's pages hear it. */
	| { type: 'at'; id: string; at: Spot | null }
	/** Someone's name, picture, logins or place in the list changed. */
	| { type: 'profiles' }
	| { type: 'readings'; readings: Reading[] }
	| { type: 'grid'; floor: string }
	| { type: 'recordings' };

export interface ErrorBody {
	error: string;
	/** Which edit of the batch was refused. */
	edit?: number;
}

export interface Paired {
	token: string;
	device: Device;
}

export interface BackupFile {
	name: string;
	size: number;
	takenAtMs: number;
}

export const API = '/lab/api';
export const MAX_EDITS = 5000;
export const MAX_RECORDING_BYTES = 95 * 1024 * 1024;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PICTURE_BYTES = 200 * 1024;
export const MAX_NAME = 60;
