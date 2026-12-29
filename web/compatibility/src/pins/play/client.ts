// From Cobalt's tools/lib/src/bundles (play-store.ts), MIT, © Alessandro Autiero.
//
// Anonymous Google Play downloads, the flow of the Aurora Store:
//
// 1. post a synthetic Android device profile to the Aurora OSS token dispenser, which answers with
//    the auth token of one of its community-contributed anonymous accounts (no user Google account
//    is involved);
// 2. `/fdfe/details` resolves the latest versionCode and versionName of the package;
// 3. `/fdfe/purchase` acquires the free app (best effort: an app the account already owns answers
//    with an error);
// 4. `/fdfe/delivery` returns the signed CDN URLs of the base APK and every split, and the cookies
//    the CDN checks;
// 5. each APK is downloaded with those cookies.
//
// Which build and splits the delivery lists (native ABI, screen density, language, Android release)
// follows the device profile posted in step 1. The dispenser refuses GitHub's runners (HTTP 403):
// this runs from a person's machine (src/cli/mirror.ts), and the jobs download from the R2 mirror.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type AppVersion, type Delivery, type DetailsTrack, parseDelivery, parseDetailsTrack } from './fdfe.ts';
import { request } from './http.ts';
import { DEFAULT_PLAY_NETWORK, type PlayNetwork } from './network.ts';

/** The dispenser rejects requests with arbitrary user agents. */
const AURORA_USER_AGENT = 'com.aurora.store-4.6.1-70';

/** The Play protocol feature bitmask `gplaydl` and the Aurora Store send on every FDFE request. */
const X_DFE_ENCODED_TARGETS = 'CAESN/qigQYC2AMBFfUbyA7SM5Ij/CvfBoIDgxXrBPsDlQUdMfOLAfoFrwEHgAcBrQYhoA0cGt4MKK0Y2gI';

/** The Finsky user agent used when the dispenser answers without `deviceInfoProvider.userAgentString`. */
const FALLBACK_FINSKY_USER_AGENT =
	'Android-Finsky/41.2.29-23 [0] [PR] 639844241 ' +
	'(api=3,versionCode=84122900,sdk=34,device=lynx,' +
	'hardware=lynx,product=lynx,platformVersionRelease=14,' +
	'model=Pixel%207a,buildId=UQ1A.231205.015,' +
	'isWideScreen=0,supportedAbis=arm64-v8a;armeabi-v7a;armeabi)';

const LOCALE = 'en_US';

/**
 * The device profiles, each a JSON object of Aurora property names (profiles/, beside this module):
 * `x86_64`, an Android 13 x86_64 emulator with Google Play, as the jobs' x86_64 images are;
 * `arm64-v8a`, a Pixel 7a on Android 13, for the apps published for ARM only.
 */
export const DEVICE_PROFILES = {
	x86_64: fileURLToPath(new URL('profiles/x86_64.json', import.meta.url)),
	'arm64-v8a': fileURLToPath(new URL('profiles/arm64-v8a.json', import.meta.url))
} as const;

export type Profile = keyof typeof DEVICE_PROFILES;

/** Credentials and device metadata the dispenser returned. */
export interface AuthContext {
	authToken: string;
	gsfId: string;
	dfeCookie: string;
	deviceCheckinConsistencyToken: string | null;
	deviceConfigToken: string | null;
	userAgent: string;
	mccMnc: string | null;
}

/** Loads an Aurora device profile: a JSON object of property names to string values. */
export function loadDeviceProfile(path: string): Record<string, unknown> {
	const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
	if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new Error(`device profile ${path} is not a JSON object`);
	}
	return parsed as Record<string, unknown>;
}

function optionalString(value: unknown): string | null {
	return typeof value === 'string' ? value : null;
}

/** Reads the dispenser's answer; fails without an `authToken`. */
export function parseDispenserResponse(json: unknown): AuthContext {
	if (json === null || typeof json !== 'object') throw new Error('Token dispenser returned an empty body');
	const body = json as Record<string, unknown>;
	const authToken = optionalString(body.authToken);
	if (authToken === null || authToken.trim().length === 0) throw new Error('Token dispenser returned no authToken');
	const provider =
		body.deviceInfoProvider !== null && typeof body.deviceInfoProvider === 'object'
			? (body.deviceInfoProvider as Record<string, unknown>)
			: null;
	const userAgent = optionalString(provider?.userAgentString);
	return {
		authToken,
		gsfId: optionalString(body.gsfId) ?? '',
		dfeCookie: optionalString(body.dfeCookie) ?? '',
		deviceCheckinConsistencyToken: optionalString(body.deviceCheckInConsistencyToken),
		deviceConfigToken: optionalString(body.deviceConfigToken),
		userAgent: userAgent !== null && userAgent.trim().length > 0 ? userAgent : FALLBACK_FINSKY_USER_AGENT,
		mccMnc: optionalString(provider?.mccMnc)
	};
}

/**
 * Obtains an anonymous token from the Aurora dispenser for `profile`, retrying a rate-limited or
 * failed request after the delays of `network.dispenserRetryDelaysMs` (reported through `onRetry`).
 * Each call may hand out a different account, and the build Google Play reports depends on the
 * account: one enrolled in an app's beta sees the beta.
 */
export async function fetchAnonymousAuth(
	profile: Record<string, unknown>,
	onRetry?: (line: string) => void,
	network: PlayNetwork = DEFAULT_PLAY_NETWORK
): Promise<AuthContext> {
	let response;
	const delays = network.dispenserRetryDelaysMs;
	for (let attempt = 0; ; attempt++) {
		response = await request(network.endpoints.dispenser, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', 'User-Agent': AURORA_USER_AGENT },
			body: JSON.stringify(profile),
			timeoutMs: network.timeoutMs
		});
		const retryable = response.status === 429 || response.status >= 500;
		if (!retryable || attempt >= delays.length) break;
		const delay = delays[attempt];
		onRetry?.(`token dispenser returned HTTP ${response.status}; retrying in ${delay / 1000}s`);
		await new Promise((resolve) => setTimeout(resolve, delay));
	}
	if (response.status !== 200) throw new Error(`Token dispenser returned HTTP ${response.status}`);
	let json: unknown;
	try {
		json = JSON.parse(new TextDecoder().decode(response.body));
	} catch {
		throw new Error('Token dispenser returned a body that is not JSON');
	}
	return parseDispenserResponse(json);
}

/** The headers every FDFE request carries. */
export function buildFdfeHeaders(auth: AuthContext): Record<string, string> {
	const headers: Record<string, string> = {
		Authorization: `Bearer ${auth.authToken}`,
		'User-Agent': auth.userAgent,
		'X-DFE-Device-Id': auth.gsfId,
		'Accept-Language': 'en-US',
		'X-DFE-Encoded-Targets': X_DFE_ENCODED_TARGETS,
		'X-DFE-Client-Id': 'am-android-google',
		'X-DFE-Network-Type': '4',
		'X-DFE-Content-Filters': '',
		'X-Limit-Ad-Tracking-Enabled': 'false',
		'X-Ad-Id': '',
		'X-DFE-UserLanguages': LOCALE,
		'X-DFE-Request-Params': 'timeoutMs=4000',
		'X-DFE-Cookie': auth.dfeCookie,
		'X-DFE-No-Prefetch': 'true'
	};
	if (auth.deviceCheckinConsistencyToken?.trim()) headers['X-DFE-Device-Checkin-Consistency-Token'] = auth.deviceCheckinConsistencyToken;
	if (auth.deviceConfigToken?.trim()) headers['X-DFE-Device-Config-Token'] = auth.deviceConfigToken;
	if (auth.mccMnc?.trim()) headers['X-DFE-MCCMNC'] = auth.mccMnc;
	return headers;
}

async function sendProtoGet(url: string, headers: Record<string, string>, network: PlayNetwork): Promise<Uint8Array> {
	const response = await request(url, {
		headers: { ...headers, 'Content-Type': 'application/x-protobuf', Accept: 'application/x-protobuf' },
		timeoutMs: network.timeoutMs
	});
	if (response.status !== 200) throw new Error(`GET ${new URL(url).pathname} returned HTTP ${response.status}`);
	return response.body;
}

/** The version the account of `headers` sees for `packageName`, its dependencies, and whether that account is enrolled in its beta. */
export async function fetchDetailsTrack(
	packageName: string,
	headers: Record<string, string>,
	network: PlayNetwork = DEFAULT_PLAY_NETWORK
): Promise<DetailsTrack> {
	const body = await sendProtoGet(`${network.endpoints.fdfe}/details?doc=${encodeURIComponent(packageName)}`, headers, network);
	return parseDetailsTrack(body, packageName);
}

/** Thrown when every account the dispenser handed out is enrolled in the app's beta, so the stable build is unknown. */
export class StableTrackError extends Error {}

/** The stable-track details of an app and the FDFE headers of the account that saw them. */
export interface StableVersion {
	details: DetailsTrack;
	headers: Record<string, string>;
	/** The beta versions the accounts set aside saw, in the order asked. */
	betaSeen: AppVersion[];
}

/**
 * What Google Play publishes for `packageName` on its stable track. The dispenser hands out shared
 * anonymous accounts, some enrolled in an app's beta, and Google Play answers each account with its
 * own track's build, so an account whose details say it is enrolled is set aside and `nextAccount`
 * is asked for another, up to `network.stableAccountAttempts` accounts in all (`headers` the first).
 * No account is ever unenrolled: the accounts are shared. Throws {@link StableTrackError} when every
 * account asked is enrolled, or when an answer does not say whether its account is (the track cannot
 * be told); the beta build is never reported in place of the stable one.
 */
export async function fetchStableVersion(
	packageName: string,
	headers: Record<string, string>,
	nextAccount: () => Promise<Record<string, string>>,
	log: (line: string) => void = () => {},
	network: PlayNetwork = DEFAULT_PLAY_NETWORK
): Promise<StableVersion> {
	const betaSeen: AppVersion[] = [];
	let current = headers;
	for (let attempt = 1; ; attempt++) {
		const details = await fetchDetailsTrack(packageName, current, network);
		if (details.beta === null) {
			throw new StableTrackError(
				`the Google Play details of ${packageName} carry no testing-program information, so the account's track cannot be told; the stable build is unknown`
			);
		}
		if (!details.beta) return { details, headers: current, betaSeen };
		betaSeen.push(details.version);
		const seen = details.version.name || String(details.version.code);
		if (attempt >= network.stableAccountAttempts) {
			throw new StableTrackError(
				`every one of the ${attempt} Google Play accounts the dispenser handed out is enrolled in the ${packageName} beta (they see ${betaSeen.map((v) => v.name || v.code).join(', ')}); the stable build is unknown`
			);
		}
		log(`the dispenser's account is enrolled in the ${packageName} beta and sees ${seen}; asking for another account`);
		current = await nextAccount();
	}
}

/** Acquires a free app; every failure is ignored, since an app the dispenser's account already owns answers 4xx. */
export async function acquire(
	packageName: string,
	versionCode: number,
	headers: Record<string, string>,
	network: PlayNetwork = DEFAULT_PLAY_NETWORK
): Promise<void> {
	try {
		await request(`${network.endpoints.fdfe}/purchase`, {
			method: 'POST',
			headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' },
			body: `doc=${encodeURIComponent(packageName)}&ot=1&vc=${versionCode}`,
			timeoutMs: network.timeoutMs
		});
	} catch {
		// Best effort, as above: the delivery request that follows reports a real failure.
	}
}

/** Resolves the download URLs and cookies of `versionCode`. */
export async function fetchDelivery(
	packageName: string,
	versionCode: number,
	headers: Record<string, string>,
	network: PlayNetwork = DEFAULT_PLAY_NETWORK
): Promise<Delivery> {
	const body = await sendProtoGet(
		`${network.endpoints.fdfe}/delivery?doc=${encodeURIComponent(packageName)}&ot=1&vc=${versionCode}`,
		headers,
		network
	);
	return parseDelivery(body, packageName);
}

/** The `Cookie` header of a CDN download, or `null` when the delivery set no cookie. */
export function cookieHeader(cookies: Map<string, string>): string | null {
	if (cookies.size === 0) return null;
	return [...cookies].map(([name, value]) => `${name}=${value}`).join('; ');
}
