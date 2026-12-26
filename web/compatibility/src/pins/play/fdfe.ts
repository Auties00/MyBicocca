// The Google Play FDFE answers the download flow reads, decoded by protobuf-es from the messages
// generated out of proto/googleplay.proto (`npm run proto`). Every answer is a ResponseWrapper whose
// payload carries the endpoint's own message: /details at field 2, /delivery at field 21.
// Adapted from Cobalt's tools/lib/src/bundles (MIT, © Alessandro Autiero), which read the delivery's
// cookies by hand from a field that Play's own schema, and its live answers, put elsewhere.
import { fromBinary, isFieldSet } from '@bufbuild/protobuf';
import { AppDetailsSchema, type Payload, ResponseWrapperSchema } from './gen/googleplay_pb.ts';

/** The version the catalogue reports for an app. */
export interface AppVersion {
	/** The monotonic `versionCode`. */
	code: number;
	/** The `versionName` (for example `159.0.8154.107`); empty when the server omitted it. */
	name: string;
}

/** One file of a delivery, with what Play says it is: checked against the download. */
export interface PlayFile {
	url: string;
	/** Its size in bytes; `null` when Play gave none. */
	size: number | null;
	/** Its SHA-256 in hex; `null` when Play gave none. */
	sha256: string | null;
}

/** One split APK of a delivery. */
export interface SplitInfo extends PlayFile {
	/** The server's split id (for example `config.en`), or `split-<n>` when it sent none. */
	name: string;
}

/** What `/fdfe/delivery` resolves: the signed CDN URLs of the base APK and its splits and the cookies they require. */
export interface Delivery {
	base: PlayFile;
	splits: SplitInfo[];
	/** Cookie name to value, in the answer's order; a repeated name keeps its first value. */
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
	/** The account is subscribed to the testing program; `null` when the answer does not say. */
	beta: boolean | null;
	/** Google Play services, a Trichrome library… */
	dependencies: Dependency[];
}

function payload(body: Uint8Array, endpoint: string, packageName: string): Payload | undefined {
	try {
		return fromBinary(ResponseWrapperSchema, body).payload;
	} catch (error) {
		throw new Error(
			`Failed to decode ${endpoint} response for '${packageName}': ${error instanceof Error ? error.message : String(error)}`,
			{
				cause: error
			}
		);
	}
}

/** Play's base64url SHA-256 (no padding) as hex; `null` when absent or not 32 bytes. */
export function sha256Hex(base64url: string): string | null {
	if (!base64url) return null;
	const bytes = Buffer.from(base64url, 'base64url');
	return bytes.length === 32 ? bytes.toString('hex') : null;
}

const size = (value: bigint) => (value > 0n ? Number(value) : null);

/** Reads the latest version out of a `/fdfe/details` response body. */
export function parseDetails(body: Uint8Array, packageName: string): AppVersion {
	return parseDetailsTrack(body, packageName).version;
}

/**
 * Reads the version, the dependencies and the account's testing-program enrolment out of a
 * `/fdfe/details` response body. Google Play sends the testing-program message to enrolled and
 * other accounts alike; its absence leaves the track unknown (`beta` is `null`).
 */
export function parseDetailsTrack(body: Uint8Array, packageName: string): DetailsTrack {
	const details = payload(body, 'details', packageName)?.detailsResponse?.docV2?.details
		?.appDetails;
	if (!details) throw new Error(`Details response missing AppDetails for '${packageName}'`);
	if (!isFieldSet(details, AppDetailsSchema.field.versionCode))
		throw new Error(`Details response missing versionCode for '${packageName}'`);
	const program = details.testingProgramInfo;
	return {
		version: { code: details.versionCode, name: details.versionString },
		beta: program ? program.subscribed || program.subscribed1 : null,
		dependencies: (details.dependencies?.dependency ?? [])
			.filter((d) => d.packageName)
			.map((d) => ({ package: d.packageName, versionCode: d.version || null }))
	};
}

/**
 * Reads the download URLs, sizes, hashes and cookies out of a `/fdfe/delivery` response body.
 * Splits without a URL are dropped; a split without a name is called `split-<n>`, `n` counting the
 * splits kept so far.
 */
export function parseDelivery(body: Uint8Array, packageName: string): Delivery {
	const data = payload(body, 'delivery', packageName)?.deliveryResponse?.appDeliveryData;
	if (!data) throw new Error(`Delivery response missing AppDeliveryData for '${packageName}'`);
	if (!data.downloadUrl.trim())
		throw new Error(
			`No download URL for '${packageName}'; app may require purchase or be unavailable`
		);
	const splits: SplitInfo[] = [];
	for (const split of data.splitDeliveryData) {
		if (!split.downloadUrl.trim()) continue;
		splits.push({
			name: split.name.trim() || `split-${splits.length}`,
			url: split.downloadUrl,
			size: size(split.downloadSize),
			sha256: sha256Hex(split.sha256)
		});
	}
	const cookies = new Map<string, string>();
	for (const { name, value } of data.downloadAuthCookie)
		if (name && !cookies.has(name)) cookies.set(name, value);
	return {
		base: { url: data.downloadUrl, size: size(data.downloadSize), sha256: sha256Hex(data.sha256) },
		splits,
		cookies
	};
}
