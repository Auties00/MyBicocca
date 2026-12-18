import catalog from '../../../../common/telemetry/catalog.json' with { type: 'json' };
import type { AnalyticsEngineDataset } from './env.ts';
import { relayError } from './errors.ts';
import { DIAGNOSTIC_ID, type TelemetryAttributes, type TelemetryEntry } from './protocol.ts';

/** The catalog's ceilings, which the client honours and the relay enforces. */
const { limits } = catalog;

/** How many batches one diagnostic id may post per window, per isolate. */
const MAX_BATCHES_PER_WINDOW = 30;
/** The rate limit's window: a minute, the most a client should wait between flushes. */
const WINDOW_MS = 60_000;
/** Past this many ids, the limiter forgets expired windows so an isolate's memory stays bounded. */
const MAX_TRACKED_IDS = 10_000;

/** A version as the about page shows it, such as `1.4.0` or `1.4.0-beta.2+abc`. */
const APP_VERSION = /^[0-9A-Za-z.+-]{1,32}$/;

/**
 * The blob each attribute is written to, after type, name, platform and app version. The order is
 * the dataset's layout (see the telemetry docs): appending is fine, reordering breaks every query.
 */
const ATTRIBUTE_BLOBS = [
	'outcome',
	'source',
	'service',
	'career_pick',
	'screen',
	'feature',
	'error_name'
] as const;

/** The only entry that may carry a stack, reduced by the client to file, line and column. */
const STACK_EVENT = 'uncaught_error';

/**
 * One frame of a reduced stack: a script's path (no origin, query or spaces), line and column, as
 * the client's `cleanStack` writes it. The stack is the one field the catalog can't enumerate, so
 * the relay holds it to this shape: a message or other free text can't pass for frames.
 */
const STACK_FRAME = /^\/\S*\.(?:[cm]?js|ts|svelte):\d+:\d+$/;

/** The one vital without a unit: a layout shift score, never above a few in practice. */
const UNITLESS_VITAL = 'cls';
/** The highest cls kept: far above any real page's, so only a broken measurement is dropped. */
const MAX_CLS = 100;

/** The part of a catalog journey or event the relay reads. */
type Platformed = { attributes: readonly string[]; platforms: readonly string[] };
/** A catalog attribute: an enum of `values`, or a `pattern` its values must match. */
type AttributeRule = { values?: readonly string[]; pattern?: string };

/** Every platform the catalog names, each of which may post batches. */
const PLATFORMS: ReadonlySet<string> = new Set(
	[...Object.values(catalog.journeys), ...Object.values(catalog.events), catalog.vitals].flatMap(
		(spec) => spec.platforms
	)
);

/** What one platform may send: its journeys and events with their attribute keys, and its vitals'. */
interface Allowed {
	journeys: ReadonlyMap<string, ReadonlySet<string>>;
	events: ReadonlyMap<string, ReadonlySet<string>>;
	/** The vitals' attribute keys, undefined when the platform sends no vitals. */
	vitals: ReadonlySet<string> | undefined;
}

/** What each platform may send, by its catalog name. */
const ALLOWED: ReadonlyMap<string, Allowed> = new Map(
	[...PLATFORMS].map((platform) => [
		platform,
		{
			journeys: forPlatform(catalog.journeys, platform),
			events: forPlatform(catalog.events, platform),
			vitals: catalog.vitals.platforms.includes(platform)
				? new Set(catalog.vitals.attributes)
				: undefined
		}
	])
);
const VITAL_NAMES: ReadonlySet<string> = new Set(catalog.vitals.names);

/** Each attribute's check, compiled once per isolate. */
const ATTRIBUTE_CHECKS = new Map<string, (value: string) => boolean>(
	Object.entries(catalog.attributes as Record<string, AttributeRule>).map(([key, rule]) => {
		if (rule.values !== undefined) {
			const values = new Set(rule.values);
			return [key, (value: string) => values.has(value)];
		}
		const pattern = new RegExp(rule.pattern ?? '$.');
		return [key, (value: string) => pattern.test(value)];
	})
);

/**
 * Receives the apps' usage and performance data at `POST /relay/x/telemetry` (the web app's, and
 * the Android and iOS apps') and writes one Analytics Engine data point per entry, indexed by the
 * diagnostic id. Everything is checked against `common/telemetry/catalog.json`, for the platform
 * the batch comes from: an entry naming anything the catalog doesn't allow that platform (a name,
 * an attribute, a value) is dropped on its own, so one stale client field never loses the rest of
 * the batch, and nothing outside the catalog is ever stored. Without a `sink` (the Vite dev and
 * preview servers) batches are checked the same way and then discarded.
 */
export function createTelemetry(
	now: () => number = Date.now
): (request: Request, sink?: AnalyticsEngineDataset) => Promise<Response> {
	const windows = new Map<string, { start: number; count: number }>();

	/** Counts a batch from `id` and says whether it is over the per-minute allowance. */
	function overLimit(id: string): boolean {
		const time = now();
		if (windows.size >= MAX_TRACKED_IDS) forgetExpired(windows, time);
		const window = windows.get(id);
		if (window === undefined || time - window.start >= WINDOW_MS) {
			windows.set(id, { start: time, count: 1 });
			return false;
		}
		window.count++;
		return window.count > MAX_BATCHES_PER_WINDOW;
	}

	return async (request, sink) => {
		if (request.method !== 'POST') return relayError(405, 'method_not_allowed', 'POST only');
		const length = Number(request.headers.get('content-length') ?? 0);
		if (length > limits.maxBatchBytes) return relayError(413, 'body_too_large', 'Batch too large');
		const text = await readCapped(request, limits.maxBatchBytes);
		if (text === undefined) return relayError(413, 'body_too_large', 'Batch too large');

		const batch = parseBatch(text);
		if (batch === undefined) {
			return relayError(400, 'bad_request', 'Expected v: 1, a diagnostic id, app and entries');
		}
		if (overLimit(batch.id)) {
			return relayError(429, 'too_many_requests', 'Too many batches from this id; retry later');
		}

		for (const item of batch.entries) {
			const entry = parseEntry(item, batch.allowed);
			if (entry !== undefined) sink?.writeDataPoint(dataPoint(batch, entry));
		}
		return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
	};
}

/** The journeys or events `platform` may send, each with the attribute keys allowed on it. */
function forPlatform(
	names: Record<string, Platformed>,
	platform: string
): ReadonlyMap<string, ReadonlySet<string>> {
	return new Map(
		Object.entries(names)
			.filter(([, spec]) => spec.platforms.includes(platform))
			.map(([name, spec]) => [name, new Set(spec.attributes)])
	);
}

/**
 * Drops every limiter window that has ended; if the map is still full, all of them, so a flood of
 * made-up ids can't grow an isolate's memory without bound.
 */
function forgetExpired(windows: Map<string, { start: number }>, time: number): void {
	for (const [id, window] of windows) {
		if (time - window.start >= WINDOW_MS) windows.delete(id);
	}
	// Still full: a flood of fresh ids. Starting over costs at most one extra window per id.
	if (windows.size >= MAX_TRACKED_IDS) windows.clear();
}

/**
 * The body as text, or undefined once it passes `max` bytes. It reads the stream itself so a body
 * without a content-length (chunked) can't make the isolate buffer more than the cap.
 */
async function readCapped(request: Request, max: number): Promise<string | undefined> {
	if (request.body === null) return '';
	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > max) {
			await reader.cancel();
			return undefined;
		}
		chunks.push(value);
	}
	const bytes = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return new TextDecoder().decode(bytes);
}

/** A batch's envelope, with its entries still unchecked. */
interface Envelope {
	id: string;
	platform: string;
	app: string;
	entries: unknown[];
	/** What the batch's platform may send. */
	allowed: Allowed;
}

/** The batch's envelope, with its entries still unchecked; undefined when the envelope is wrong. */
function parseBatch(text: string): Envelope | undefined {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return undefined;
	}
	if (!isRecord(value)) return undefined;
	const { v, id, platform, app, entries } = value;
	if (v !== 1) return undefined;
	if (typeof id !== 'string' || !DIAGNOSTIC_ID.test(id)) return undefined;
	if (typeof platform !== 'string') return undefined;
	const allowed = ALLOWED.get(platform);
	if (allowed === undefined) return undefined;
	if (typeof app !== 'string' || !APP_VERSION.test(app)) return undefined;
	if (!Array.isArray(entries) || entries.length > limits.maxEventsPerBatch) return undefined;
	return { id, platform, app, entries, allowed };
}

/** `value` as an entry the catalog allows the batch's platform, or undefined to drop it. */
function parseEntry(value: unknown, allowed: Allowed): TelemetryEntry | undefined {
	if (!isRecord(value)) return undefined;
	const { type, name, attributes } = value;
	if (typeof name !== 'string') return undefined;
	switch (type) {
		case 'journey': {
			const keys = allowed.journeys.get(name);
			const checked = keys && parseAttributes(attributes, keys);
			const { ms } = value;
			if (checked === undefined || !hasOnlyKeys(value, ['type', 'name', 'ms', 'attributes'])) {
				return undefined;
			}
			if (!inRange(ms, limits.maxDurationMs)) return undefined;
			return { type, name, ms, attributes: checked };
		}
		case 'event': {
			const keys = allowed.events.get(name);
			const checked = keys && parseAttributes(attributes, keys);
			const { stack } = value;
			if (checked === undefined || !hasOnlyKeys(value, ['type', 'name', 'attributes', 'stack'])) {
				return undefined;
			}
			if (stack === undefined) return { type, name, attributes: checked };
			const stackAllowed = name === STACK_EVENT && isStack(stack);
			return stackAllowed ? { type, name, attributes: checked, stack } : undefined;
		}
		case 'vital': {
			const checked =
				allowed.vitals && VITAL_NAMES.has(name) && parseAttributes(attributes, allowed.vitals);
			const { value: measured } = value;
			if (!checked || !hasOnlyKeys(value, ['type', 'name', 'value', 'attributes'])) {
				return undefined;
			}
			const max = name === UNITLESS_VITAL ? MAX_CLS : limits.maxDurationMs;
			return inRange(measured, max)
				? { type, name, value: measured, attributes: checked }
				: undefined;
		}
		default:
			return undefined;
	}
}

/** `value` when every key is in `allowed` and every value passes the catalog, else undefined. */
function parseAttributes(
	value: unknown,
	allowed: ReadonlySet<string>
): TelemetryAttributes | undefined {
	if (!isRecord(value)) return undefined;
	const attributes: Record<string, string> = {};
	for (const [key, item] of Object.entries(value)) {
		const check = ATTRIBUTE_CHECKS.get(key);
		if (!allowed.has(key) || check === undefined) return undefined;
		if (typeof item !== 'string' || !check(item)) return undefined;
		attributes[key] = item;
	}
	return attributes;
}

/**
 * The entry as the dataset stores it: the id as index; type, name, platform, app version, the
 * attributes in {@link ATTRIBUTE_BLOBS} order and the stack as blobs, `''` where absent so
 * positions never shift; the duration or value (0 for an event) and a count of 1 as doubles, so
 * `SUM(double2)` counts.
 */
function dataPoint({ id, platform, app }: Envelope, entry: TelemetryEntry) {
	const measure = entry.type === 'journey' ? entry.ms : entry.type === 'vital' ? entry.value : 0;
	const stack = entry.type === 'event' ? (entry.stack ?? '') : '';
	return {
		indexes: [id],
		blobs: [
			entry.type,
			entry.name,
			platform,
			app,
			...ATTRIBUTE_BLOBS.map((key) => entry.attributes[key] ?? ''),
			stack
		],
		doubles: [measure, 1]
	};
}

/** Whether `value` is a reduced stack: frames of {@link STACK_FRAME}, within the catalog's cap. */
function isStack(value: unknown): value is string {
	if (typeof value !== 'string' || value.length > limits.maxStackChars) return false;
	return value === '' || value.split('\n').every((frame) => STACK_FRAME.test(frame));
}

/** Whether `value` is a JSON object (not null, not an array), so its keys can be read. */
function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Whether `value` has no key outside `keys`: an entry carrying anything else (a message, a URL)
 * is dropped rather than trimmed, so a client that starts sending more is noticed, not trusted.
 */
function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
	return Object.keys(value).every((key) => keys.includes(key));
}

/** Whether `value` is a finite number from 0 to `max`. */
function inRange(value: unknown, max: number): value is number {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;
}
