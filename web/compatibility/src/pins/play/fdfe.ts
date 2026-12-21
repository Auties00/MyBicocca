// From Cobalt's tools/lib/src/bundles (fdfe.ts), MIT, © Alessandro Autiero.
//
// The Google Play FDFE responses the download flow reads, decoded by protobufjs over the schema in
// fdfe.proto (beside this file). Every response is a `ResponseWrapper` whose `payload` (field 1)
// carries the endpoint's answer: `/details` at field 2, `/delivery` at field 21.
//
// The messages are read with protobufjs's `Reader` against the loaded schema, with protobuf's
// parsing rules, which the code protobufjs generates does not follow: a singular message sent twice
// merges both occurrences (an enrolled account's `testingProgramInfo` cannot be hidden by a later
// empty copy), a scalar sent twice keeps the last value, and a declared field on the wire with
// another wire type than its schema type is malformed. Only fields on the wire become properties of
// the decoded object, so absence (of the versionCode, a cookie's name or value) is told from the
// object's own properties. Undeclared fields, groups included, are skipped.
import { fileURLToPath } from 'node:url';
import protobuf from 'protobufjs';

/**
 * The first byte of a cookie entry at `AppDeliveryData` field 4: the tag of its length-delimited
 * field 1 (`name`). The upstream schema overloads field 4 with OBB/asset-pack entries, which start
 * otherwise and are skipped.
 */
export const COOKIE_TAG_LENGTH_DELIMITED = 0x0a;

/** The schema, beside this module. */
export const FDFE_PROTO = fileURLToPath(new URL('fdfe.proto', import.meta.url));

/** The version the catalogue reports for an app. */
export interface AppVersion {
	/** The monotonic `versionCode`. */
	code: number;
	/** The `versionName` (for example `159.0.8154.107`); empty when the server omitted it. */
	name: string;
}

/** One split APK of a delivery. */
export interface SplitInfo {
	/** The server's split id (for example `config.en`), or `split-<n>` when it sent none. */
	name: string;
	url: string;
}

/** What `/fdfe/delivery` resolves: the signed CDN URLs of the base APK and its splits and the cookies they require. */
export interface Delivery {
	baseUrl: string;
	splits: SplitInfo[];
	/** Cookie name to value, in wire order; a repeated name keeps its first value. */
	cookies: Map<string, string>;
}

/** A package Google Play installs before the app. */
export interface Dependency {
	package: string;
	/** The lowest versionCode it needs; `null` when the answer names none. */
	versionCode: number | null;
}

/**
 * What `/fdfe/details` tells the account that asked: the version it would install, the packages it
 * depends on, and whether that account is enrolled in the app's testing program (the beta), in which
 * case the version is the beta's, not the stable track's.
 */
export interface DetailsTrack {
	version: AppVersion;
	/**
	 * `AppDetails.testingProgramInfo` (field 35) says the account is subscribed (field 2 or 3 true);
	 * `null` when the answer has no such message, so the track cannot be told.
	 */
	beta: boolean | null;
	/** `AppDetails.dependencies` (field 34): Google Play services, a Trichrome library… */
	dependencies: Dependency[];
}

/** Groups nested deeper than this are malformed. */
const MAX_DEPTH = 64;

interface Types {
	wrapper: protobuf.Type;
	cookie: protobuf.Type;
}

let types: Types | null = null;

/** The decoded types of fdfe.proto, loaded once. */
function fdfeTypes(): Types {
	if (types === null) {
		const root = protobuf.loadSync(FDFE_PROTO);
		root.resolveAll();
		types = { wrapper: root.lookupType('fdfe.ResponseWrapper'), cookie: root.lookupType('fdfe.HttpCookie') };
	}
	return types;
}

/** A view of `body` protobufjs reads with Node's UTF-8 decoder (malformed sequences become U+FFFD, as TextDecoder). */
function buffer(body: Uint8Array): Buffer {
	return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
}

type Decoded = Record<string, unknown>;

/** The wire type a declared field of fdfe.proto is sent with. */
function wireTypeOf(field: protobuf.Field): number {
	return field.resolvedType instanceof protobuf.Type || field.type === 'string' || field.type === 'bytes' ? 2 : 0;
}

/** Skips a group whose start tag (of field `id`) was just read, nested groups included. */
function skipGroup(reader: protobuf.Reader, id: number, end: number, depth: number): void {
	if (depth > MAX_DEPTH) throw new Error('groups nested too deeply');
	for (;;) {
		if (reader.pos >= end) throw new Error('unterminated group');
		const tag = reader.uint32();
		const wireType = tag & 7;
		if (wireType === 4) {
			if (tag >>> 3 !== id) throw new Error('mismatched end-group tag');
			return;
		}
		if (wireType === 3) skipGroup(reader, tag >>> 3, end, depth + 1);
		else reader.skipType(wireType);
	}
}

/**
 * Reads the fields of a `type` message between the reader's position and `end` into `into` (a new
 * object, or the one an earlier occurrence of the same message field produced, which merges them).
 */
function readMessage(type: protobuf.Type, reader: protobuf.Reader, end: number, depth: number, into: Decoded = {}): Decoded {
	if (depth > MAX_DEPTH) throw new Error('messages nested too deeply');
	while (reader.pos < end) {
		const tag = reader.uint32();
		const wireType = tag & 7;
		const id = tag >>> 3;
		if (id === 0) throw new Error('field number 0');
		if (wireType === 4) throw new Error('end-group tag without a group');
		const field = type.fieldsById[id];
		if (!field) {
			if (wireType === 3) skipGroup(reader, id, end, depth + 1);
			else reader.skipType(wireType);
		} else {
			if (wireType !== wireTypeOf(field)) throw new Error(`field ${type.name}.${field.name} (${id}) has wire type ${wireType}`);
			let value: unknown;
			if (field.resolvedType instanceof protobuf.Type) {
				const length = reader.uint32();
				if (length > end - reader.pos) throw new Error(`field ${type.name}.${field.name} runs past its message`);
				const previous = field.repeated ? undefined : (into[field.name] as Decoded | undefined);
				value = readMessage(field.resolvedType, reader, reader.pos + length, depth + 1, previous);
			} else if (field.type === 'string') value = reader.string();
			else if (field.type === 'bytes') value = reader.bytes();
			else if (field.type === 'bool') value = reader.bool();
			else if (field.type === 'int32') value = reader.int32();
			else throw new Error(`fdfe.proto field type ${field.type} is not read`);
			if (field.repeated) ((into[field.name] ??= []) as unknown[]).push(value);
			else into[field.name] = value;
		}
		if (reader.pos > end) throw new Error(`a field of ${type.name} runs past its message`);
	}
	return into;
}

/** Decodes `body` as a `type` message. */
function decode(type: protobuf.Type, body: Uint8Array): Decoded {
	const reader = protobuf.Reader.create(buffer(body));
	return readMessage(type, reader, reader.len, 0);
}

function has(message: Decoded | null | undefined, field: string): boolean {
	return message !== null && message !== undefined && Object.hasOwn(message, field);
}

function child(message: Decoded | null | undefined, field: string): Decoded | null {
	return has(message, field) ? ((message![field] as Decoded | null) ?? null) : null;
}

function payload(body: Uint8Array, endpoint: string, packageName: string): Decoded | null {
	let wrapper: Decoded;
	try {
		wrapper = decode(fdfeTypes().wrapper, body);
	} catch (error) {
		if (error instanceof Error) throw new Error(`Failed to decode ${endpoint} response for '${packageName}': ${error.message}`);
		throw error;
	}
	return child(wrapper, 'payload');
}

/** Reads the latest version out of a `/fdfe/details` response body. */
export function parseDetails(body: Uint8Array, packageName: string): AppVersion {
	return parseDetailsTrack(body, packageName).version;
}

/**
 * Reads the version, the dependencies and the account's testing-program enrolment out of a
 * `/fdfe/details` response body. The enrolment is read from `AppDetails.testingProgramInfo { bool
 * subscribed = 2; bool subscribed1 = 3; }`, the fields the Aurora Store reads to show "you are a
 * beta tester". Google Play sends the message to enrolled and other accounts alike; its absence
 * leaves the track unknown (`beta` is `null`).
 */
export function parseDetailsTrack(body: Uint8Array, packageName: string): DetailsTrack {
	const details = child(child(child(child(payload(body, 'details', packageName), 'detailsResponse'), 'docV2'), 'docDetails'), 'appDetails');
	if (!details) throw new Error(`Details response missing AppDetails for '${packageName}'`);
	if (!has(details, 'versionCode')) throw new Error(`Details response missing versionCode for '${packageName}'`);
	const program = child(details, 'testingProgramInfo');
	const beta = program === null ? null : program.subscribed === true || program.subscribed1 === true;
	const dependencies = ((child(details, 'dependencies')?.dependency as Decoded[] | undefined) ?? [])
		.filter((d) => has(d, 'packageName'))
		.map((d) => ({ package: d.packageName as string, versionCode: has(d, 'versionCode') ? (d.versionCode as number) : null }));
	return {
		version: { code: details.versionCode as number, name: has(details, 'versionName') ? (details.versionName as string) : '' },
		beta,
		dependencies
	};
}

/** Decodes a field-4 entry as a cookie, or returns `null` for an OBB entry or a malformed one. */
export function parseCookie(entry: Uint8Array): { name: string; value: string } | null {
	let message: Decoded;
	try {
		message = decode(fdfeTypes().cookie, entry);
	} catch {
		return null;
	}
	return has(message, 'name') && has(message, 'value') ? { name: message.name as string, value: message.value as string } : null;
}

/**
 * Reads the download URLs and cookies out of a `/fdfe/delivery` response body. Splits without a URL
 * are dropped; a split without a name is called `split-<n>`, `n` counting the splits kept so far.
 */
export function parseDelivery(body: Uint8Array, packageName: string): Delivery {
	const data = child(child(payload(body, 'delivery', packageName), 'deliveryResponse'), 'appDeliveryData');
	if (!data) throw new Error(`Delivery response missing AppDeliveryData for '${packageName}'`);
	const baseUrl = has(data, 'downloadUrl') ? (data.downloadUrl as string) : '';
	if (baseUrl.trim().length === 0) {
		throw new Error(`No download URL for '${packageName}'; app may require purchase or be unavailable`);
	}
	const splits: SplitInfo[] = [];
	for (const split of (data.splits as Decoded[] | undefined) ?? []) {
		const url = has(split, 'downloadUrl') ? (split.downloadUrl as string) : '';
		if (url.trim().length === 0) continue;
		const name = has(split, 'name') ? (split.name as string) : '';
		splits.push({ name: name.trim().length === 0 ? `split-${splits.length}` : name, url });
	}
	const cookies = new Map<string, string>();
	for (const entry of (data.field4Entries as Uint8Array[] | undefined) ?? []) {
		if (entry.length === 0 || entry[0] !== COOKIE_TAG_LENGTH_DELIMITED) continue;
		const cookie = parseCookie(entry);
		if (cookie && cookie.name.length > 0 && !cookies.has(cookie.name)) cookies.set(cookie.name, cookie.value);
	}
	return { baseUrl, splits, cookies };
}
