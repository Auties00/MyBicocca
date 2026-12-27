import {
	MAX_EDITS,
	type AreaUse,
	type Batch,
	type BeaconStatus,
	type Edit,
	type Kind,
	type LineLayer,
	type PageMessage,
	type Reading
} from './protocol.ts';

/** Null if the value is fine, else what is wrong with it. */
type Check = (v: unknown) => string | null;

interface FieldSpec {
	check: Check;
	required: boolean;
}

const text =
	(max: number): Check =>
	(v) =>
		typeof v === 'string' && v.length <= max ? null : `must be text of at most ${max} characters`;

const name: Check = (v) =>
	typeof v === 'string' && v.trim() !== '' && v.length <= 80 ? null : 'must be a short text';

const number =
	(min: number, max: number): Check =>
	(v) =>
		typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
			? null
			: `must be a number from ${min} to ${max}`;

const bool: Check = (v) => (typeof v === 'boolean' ? null : 'must be true or false');

const oneOf =
	(...values: string[]): Check =>
	(v) =>
		typeof v === 'string' && values.includes(v) ? null : `must be one of ${values.join(', ')}`;

const list =
	(item: Check, min: number, max: number): Check =>
	(v) => {
		if (!Array.isArray(v) || v.length < min || v.length > max)
			return `must be a list of ${min} to ${max} values`;
		for (const x of v) {
			const wrong = item(x);
			if (wrong) return `has a value that ${wrong}`;
		}
		return null;
	};

const metres = number(-10_000, 10_000);
const timeMs = number(0, 4_102_444_800_000);

/** x0, y0, x1, y1, …: at least `minPoints` points. */
const polyline =
	(minPoints: number): Check =>
	(v) =>
		list(metres, 2 * minPoints, 4000)(v) ??
		((v as number[]).length % 2 === 0 ? null : 'must hold whole x, y pairs');

const need = (check: Check): FieldSpec => ({ check, required: true });
const may = (check: Check): FieldSpec => ({ check, required: false });

const LAYERS: LineLayer[] = ['walls', 'openings', 'stairs'];
const USES: AreaUse[] = ['corridor', 'room', 'stairs', 'lift', 'blocked'];
const STATUSES: BeaconStatus[] = ['mounted', 'spare', 'missing', 'broken', 'excluded'];

export const SCHEMA: Record<Kind, Record<string, FieldSpec>> = {
	floor: {
		level: need(number(-10, 50)),
		bounds: need(list(metres, 4, 4))
	},
	line: {
		floor: need(name),
		layer: need(oneOf(...LAYERS)),
		points: need(polyline(2))
	},
	area: {
		floor: need(name),
		use: need(oneOf(...USES)),
		points: need(polyline(3)),
		order: need(number(0, Number.MAX_SAFE_INTEGER))
	},
	room: {
		floor: need(name),
		number: need(text(80)),
		name: may(text(200)),
		use: need(text(80)),
		x: need(metres),
		y: need(metres)
	},
	beacon: {
		label: need(name),
		code: may(text(80)),
		broadcastId: may(text(120)),
		otherIds: may(list(text(120), 0, 40)),
		mac: may(text(40)),
		building: may(text(40)),
		floor: may(text(40)),
		x: may(metres),
		y: may(metres),
		z: may(metres),
		wall: may(text(80)),
		place: may(text(1000)),
		status: need(oneOf(...STATUSES)),
		txPower: may(number(-127, 127)),
		intervalMs: may(number(20, 60_000)),
		slots: may(list(text(20), 0, 10)),
		frames: may(list(text(20), 0, 10)),
		photo: may(text(80)),
		batteryResetAtMs: may(timeMs),
		createdAtMs: may(timeMs)
	},
	checkpoint: {
		name: need(name),
		floor: need(name),
		x: need(metres),
		y: need(metres),
		description: may(text(1000)),
		temporary: may(bool),
		measured: may(bool)
	},
	route: {
		name: need(name),
		checkpoints: need(list(name, 0, 500))
	},
	phone: {
		name: need(name),
		model: may(text(80)),
		osVersion: may(text(40)),
		hasBaro: may(bool),
		hasGyro: may(bool),
		rtt: may(bool),
		notes: may(text(1000))
	}
};

/** The kinds whose changes make a floor's walkable areas out of date. */
export const PLAN_KINDS: readonly Kind[] = ['floor', 'line', 'area', 'room'];

export function isKind(v: unknown): v is Kind {
	return typeof v === 'string' && Object.hasOwn(SCHEMA, v);
}

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;

export function isId(v: unknown): v is string {
	return typeof v === 'string' && ID.test(v);
}

/** Checks the fields being set; a null clears an optional field. */
export function checkFields(kind: Kind, fields: Record<string, unknown>): string | null {
	const spec = SCHEMA[kind];
	for (const [key, value] of Object.entries(fields)) {
		if (!Object.hasOwn(spec, key)) return `${kind} has no field "${key}"`;
		if (value === null && !spec[key].required) continue;
		const wrong = spec[key].check(value);
		if (wrong) return `${kind}.${key} ${wrong}`;
	}
	return null;
}

/** The first required field an item lacks. */
export function missingField(kind: Kind, fields: Record<string, unknown>): string | null {
	for (const [key, spec] of Object.entries(SCHEMA[kind])) {
		if (spec.required && fields[key] === undefined) return key;
	}
	return null;
}

export function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string; edit?: number };

export function parseBatch(v: unknown): Parsed<Batch> {
	if (!isRecord(v)) return { ok: false, error: 'expected a batch' };
	if (!isId(v.id)) return { ok: false, error: 'the batch needs an id' };
	if (!Number.isSafeInteger(v.base) || (v.base as number) < 0)
		return { ok: false, error: 'the batch needs a base revision' };
	if (!Array.isArray(v.edits) || v.edits.length === 0 || v.edits.length > MAX_EDITS)
		return { ok: false, error: `a batch holds 1 to ${MAX_EDITS} edits` };
	const edits: Edit[] = [];
	for (const [i, e] of v.edits.entries()) {
		const bad = (error: string) => ({ ok: false as const, error, edit: i });
		if (!isRecord(e) || !isKind(e.kind)) return bad('unknown kind of item');
		if (!isId(e.id)) return bad('the item needs an id');
		if (e.op === 'delete') {
			edits.push({ op: 'delete', kind: e.kind, id: e.id });
			continue;
		}
		if (e.op !== 'set' || !isRecord(e.fields)) return bad('unknown edit');
		const wrong = checkFields(e.kind, e.fields);
		if (wrong) return bad(wrong);
		edits.push({ op: 'set', kind: e.kind, id: e.id, fields: e.fields });
	}
	return { ok: true, value: { id: v.id, base: v.base as number, edits } };
}

export function parseReadings(v: unknown): Parsed<Reading[]> {
	if (!Array.isArray(v) || v.length > 1000) return { ok: false, error: 'expected a list' };
	const out: Reading[] = [];
	for (const r of v) {
		if (!isRecord(r) || !isId(r.beacon) || timeMs(r.seenAtMs))
			return { ok: false, error: 'a reading needs a beacon and a time' };
		const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
		out.push({
			beacon: r.beacon,
			seenAtMs: r.seenAtMs as number,
			battMv: num(r.battMv),
			tempC: num(r.tempC),
			rssi: num(r.rssi)
		});
	}
	return { ok: true, value: out };
}

/** What an open page says about itself, or null if it is nothing we know. */
export function parsePageMessage(text: string): PageMessage | null {
	let v: unknown;
	try {
		v = JSON.parse(text);
	} catch {
		return null;
	}
	if (!isRecord(v) || v.type !== 'at') return null;
	if (v.at === null) return { type: 'at', at: null };
	if (!isRecord(v.at)) return null;
	const { floor, x, y, item } = v.at;
	if (!isId(floor) || metres(x) || metres(y)) return null;
	if (item !== null) {
		const [kind, id, more] = typeof item === 'string' ? item.split(' ') : [];
		if (!isKind(kind) || !isId(id) || more !== undefined) return null;
	}
	return { type: 'at', at: { floor, x: x as number, y: y as number, item: item as string | null } };
}
