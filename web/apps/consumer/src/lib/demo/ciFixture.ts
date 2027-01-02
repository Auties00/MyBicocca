/**
 * The compatibility suite's accounts (web/compatibility, src/site). The suite's test site injects
 * `window.__ciSetup` into every page; its `fixture` makes the demo answer as an edge case of real
 * accounts instead of as the demo student. Nowhere else is it set, and then nothing changes.
 *
 * - `empty`: every route answers its empty variant, as the `empty` scenario does on the dev server,
 *   but for the routes that make the account (`account` in router.ts: its careers). A student with
 *   no data still has a career, and an account without one cannot be signed into at all.
 * - `huge`: every list (an array of objects, the outermost on its path) holds `HUGE_COPIES` times its
 *   items. A copy's ids are the original's plus a multiple of `COPY` (numbers) or end in `~ci<n>`
 *   (text), so lists keep distinct keys, and a request naming a copy is answered as for its original.
 *   Only such ids are mapped back: `COPY` is far above any timestamp in seconds or milliseconds, and an
 *   id's remainder must be below `ID_LIMIT`, which a microsecond timestamp's never is.
 * - `long-names`: names, titles and descriptions get a long tail with a word too long for any line.
 *
 * `faults` beside it holds the rules of the scenarios (scenarios.ts) for this document's requests, such as a
 * booking whose answer is lost.
 *
 * The answers of the demo's transport, and the data the demo seeds the app with directly on first use
 * (the viewing history, `demoProgress`; the appointments, `demoReservations`; through `ciSeed`), follow
 * the fixture. What does not: the Affluences account link (credentials, not data the app shows).
 * Seeds are kept by the app once written, so a profile that already holds them keeps its first ones.
 */
const CI_FIXTURES = ['normal', 'empty', 'huge', 'long-names'] as const;
export type CiFixture = (typeof CI_FIXTURES)[number];

/** The fixture the suite asked for in this document, or `normal`. */
export function ciFixture(): CiFixture {
	const fixture = (globalThis as { __ciSetup?: { fixture?: unknown } }).__ciSetup?.fixture;
	return CI_FIXTURES.find((known) => known === fixture) ?? 'normal';
}

/** The scenario rules the suite asked for in this document, if any. */
export function ciFaults(): Readonly<Record<string, unknown>> | undefined {
	const faults = (globalThis as { __ciSetup?: { faults?: unknown } }).__ciSetup?.faults;
	return typeof faults === 'object' && faults !== null
		? (faults as Record<string, unknown>)
		: undefined;
}

/** How many times each list's items appear in the huge account. */
export const HUGE_COPIES = 12;
/** A numeric id of a copy is the original's plus `COPY` times the copy's number (a safe integer). */
export const COPY = 500_000_000_000_000;
/** Ids are below this; a number whose remainder is not was never an id of a copy. */
const ID_LIMIT = 1_000_000_000_000;
/** What a long name ends with. */
export const LONG_TAIL =
	' — Psiconeuroendocrinoimmunologiacomparata e applicazioni interdisciplinari nei contesti organizzativi';

/**
 * Keys that hold ids: `id`, camelCase `…Id`, snake `…_id`, Moodle's lowercase ones. Esse3's
 * academic-year ids (`aaId`, `aaIscrId`…) are years and stay as they are.
 */
function isIdKey(key: string): boolean {
	if (/^aa[A-Z]/.test(key)) return false;
	return (
		key === 'id' ||
		key === 'code' ||
		/[a-z0-9](Id|ID)$/.test(key) ||
		/_id$/.test(key) ||
		/^(course|user|module|cm|section|instance|context|item|group|forum|discussion|assign|quiz|attempt|entry|category|file)id$/.test(
			key
		)
	);
}

/** Keys of text a person reads as a name: what `long-names` stretches. */
function isNameKey(key: string): boolean {
	if (/^(shortname|username|filename|idnumber)$/i.test(key) || /url$/i.test(key)) return false;
	return /(name|nome|des|title|titolo|description|label|subject)$/i.test(key);
}

function copyOf(value: unknown, copy: number, key = ''): unknown {
	if (copy === 0) return value;
	if (Array.isArray(value)) return value.map((item) => copyOf(item, copy));
	if (value !== null && typeof value === 'object')
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copyOf(v, copy, k)]));
	if (!isIdKey(key)) return value;
	if (typeof value === 'number' && Number.isInteger(value)) return value + copy * COPY;
	if (typeof value === 'string' && value !== '') return `${value}~ci${copy}`;
	return value;
}

const isList = (value: unknown): value is object[] =>
	Array.isArray(value) &&
	value.length > 0 &&
	value.every((item) => item !== null && typeof item === 'object' && !Array.isArray(item));

/** The answer's data as the fixture has it. */
export function reshape(value: unknown, fixture: CiFixture, key = ''): unknown {
	if (fixture === 'huge' && isList(value))
		return Array.from({ length: HUGE_COPIES }, (_, copy) =>
			value.map((item) => copyOf(item, copy))
		).flat();
	if (Array.isArray(value)) return value.map((item) => reshape(item, fixture));
	if (value !== null && typeof value === 'object')
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, reshape(v, fixture, k)]));
	if (
		fixture === 'long-names' &&
		typeof value === 'string' &&
		isNameKey(key) &&
		/\p{L}{3}/u.test(value)
	)
		return value + LONG_TAIL;
	return value;
}

/** An id as a request names it, back to the original's when it names a copy. */
export function originalId(text: string): string {
	if (/^\d+$/.test(text)) {
		const value = Number(text);
		const copy = Number.isSafeInteger(value) && value >= COPY && value % COPY < ID_LIMIT;
		return copy ? String(value % COPY) : text;
	}
	return text.replace(/~ci\d+$/, '');
}

/**
 * The address with every path segment and query value naming a copy put back to the original's;
 * anything else is left exactly as it was written.
 */
export function originalUrl(url: URL): URL {
	const back = new URL(url);
	back.pathname = url.pathname
		.split('/')
		.map((segment) => {
			let text: string;
			try {
				text = decodeURIComponent(segment);
			} catch {
				return segment;
			}
			const original = originalId(text);
			return original === text ? segment : encodeURIComponent(original);
		})
		.join('/');
	const named = [...url.searchParams];
	if (named.some(([, value]) => originalId(value) !== value))
		back.search = new URLSearchParams(
			named.map(([name, value]) => [name, originalId(value)])
		).toString();
	return back;
}

/** A request body with the ids of copies put back, where it is a form; anything else as it is. */
export function originalBody(body: BodyInit | null | undefined): BodyInit | null | undefined {
	const fields = (form: URLSearchParams) => {
		const back = new URLSearchParams();
		for (const [name, value] of form) back.append(name, originalId(value));
		return back;
	};
	if (body instanceof URLSearchParams) return fields(body);
	if (typeof body === 'string' && /^[^=&\s]+=[^&]*(&[^=&\s]+=[^&]*)*$/.test(body))
		return fields(new URLSearchParams(body)).toString();
	if (body instanceof FormData) {
		const back = new FormData();
		for (const [name, value] of body)
			back.append(name, typeof value === 'string' ? originalId(value) : value);
		return back;
	}
	return body;
}

/** The answer as the fixture has it: JSON bodies reshaped, anything else as it is. */
export async function reshapeResponse(response: Response, fixture: CiFixture): Promise<Response> {
	if (fixture !== 'huge' && fixture !== 'long-names') return response;
	if (!response.headers.get('content-type')?.includes('json')) return response;
	const text = await response.clone().text();
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		return response;
	}
	const headers = new Headers(response.headers);
	headers.delete('content-length');
	return new Response(JSON.stringify(reshape(data, fixture)), {
		status: response.status,
		statusText: response.statusText,
		headers
	});
}

/** Data the demo seeds the app with directly, not through its transport, as the fixture has it. */
export function ciSeed<T>(items: T[]): T[] {
	const fixture = ciFixture();
	if (fixture === 'normal') return items;
	if (fixture === 'empty') return [];
	return reshape(items, fixture) as T[];
}

/** `ciSeed` for seeds kept by id, rebuilt by `keyOf` so that copies keep ids of their own. */
export function ciSeedRecord<T>(
	record: Record<string, T>,
	keyOf: (item: T) => string | number
): Record<string, T> {
	if (ciFixture() === 'normal') return record;
	return Object.fromEntries(
		ciSeed(Object.values(record)).map((item) => [String(keyOf(item)), item])
	);
}
