// What the suite asks of Google Play: the latest release an app publishes to a device profile, and
// the files of one release (the base APK and every split), downloaded, measured and hashed. One
// dispenser account per profile serves every app asked with it.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import {
	DEVICE_PROFILES,
	acquire,
	buildFdfeHeaders,
	cookieHeader,
	fetchAnonymousAuth,
	fetchDelivery,
	fetchDetailsTrack,
	fetchStableVersion,
	loadDeviceProfile,
	type Profile
} from './client.ts';
import type { AppVersion, Delivery, Dependency } from './fdfe.ts';
import { downloadToFile } from './http.ts';
import { DEFAULT_PLAY_NETWORK, type PlayNetwork } from './network.ts';

/**
 * Which build is taken: `stable`, that of an account not enrolled in the app's beta (accounts that
 * are, are set aside); `any`, that of the first account, for an app with no testing program on
 * Google Play (its details say nothing of one, so the stable rule cannot be applied).
 */
export type Track = 'stable' | 'any';

export interface Published {
	version: AppVersion;
	dependencies: Dependency[];
}

/** A file of a delivery, on disk. */
export interface DeliveredFile {
	/** `base`, or the split's id (`config.en`). */
	name: string;
	path: string;
	size: number;
	sha256: string;
}

/** A file's SHA-256, in hex. */
async function sha256Of(file: string): Promise<string> {
	const hash = createHash('sha256');
	await pipeline(createReadStream(file), hash);
	return hash.digest('hex');
}

/** Google Play, through one dispenser account per profile, each asked for only once it is needed. */
export class Play {
	readonly #sessions = new Map<Profile, Promise<Record<string, string>>>();
	readonly #log: (line: string) => void;
	readonly network: PlayNetwork;

	constructor(log: (line: string) => void = () => {}, network: PlayNetwork = DEFAULT_PLAY_NETWORK) {
		this.#log = log;
		this.network = network;
	}

	/** A fresh account for `profile`. */
	async #account(profile: Profile): Promise<Record<string, string>> {
		const auth = await fetchAnonymousAuth(loadDeviceProfile(DEVICE_PROFILES[profile]), this.#log, this.network);
		return buildFdfeHeaders(auth);
	}

	#headers(profile: Profile): Promise<Record<string, string>> {
		let found = this.#sessions.get(profile);
		if (!found) {
			found = this.#account(profile);
			this.#sessions.set(profile, found);
		}
		return found;
	}

	/** The release Google Play publishes for `packageName` to `profile`, on `track`. */
	async latest(packageName: string, profile: Profile, track: Track): Promise<Published> {
		const headers = await this.#headers(profile);
		if (track === 'any') {
			const details = await fetchDetailsTrack(packageName, headers, this.network);
			return { version: details.version, dependencies: details.dependencies };
		}
		const stable = await fetchStableVersion(packageName, headers, () => this.#account(profile), this.#log, this.network);
		// The account that saw the stable build serves the profile's later questions.
		this.#sessions.set(profile, Promise.resolve(stable.headers));
		return { version: stable.details.version, dependencies: stable.details.dependencies };
	}

	/** The signed addresses of a release's files, and the headers their CDN wants. */
	async delivery(packageName: string, profile: Profile, versionCode: number): Promise<{ delivery: Delivery; headers: Record<string, string> }> {
		const headers = await this.#headers(profile);
		await acquire(packageName, versionCode, headers, this.network);
		const delivery = await fetchDelivery(packageName, versionCode, headers, this.network);
		const cookie = cookieHeader(delivery.cookies);
		return { delivery, headers: cookie ? { Cookie: cookie } : {} };
	}

	/**
	 * Downloads every file of a release into `dir` (base first, then the splits in the delivery's
	 * order), each named by `fileName`, measured and hashed, and checked against the size and SHA-256
	 * the delivery gives.
	 */
	async download(
		packageName: string,
		profile: Profile,
		versionCode: number,
		dir: string,
		fileName: (name: string) => string
	): Promise<DeliveredFile[]> {
		const { delivery, headers } = await this.delivery(packageName, profile, versionCode);
		const files: DeliveredFile[] = [];
		for (const { name, url, size: declared, sha256: declaredSha256 } of [{ name: 'base', ...delivery.base }, ...delivery.splits]) {
			if (files.some((f) => f.name === name)) throw Error(`${packageName} ${versionCode}: the delivery lists ${name} twice`);
			const path = join(dir, fileName(name));
			const { size } = await downloadToFile(url, path, headers, undefined, this.network.timeoutMs);
			const sha256 = await sha256Of(path);
			// What Play says the file is, checked before it is ever pinned.
			if (declared !== null && size !== declared) throw Error(`${packageName} ${versionCode} ${name}: ${size} bytes, Play says ${declared}`);
			if (declaredSha256 !== null && sha256 !== declaredSha256)
				throw Error(`${packageName} ${versionCode} ${name}: SHA-256 ${sha256}, Play says ${declaredSha256}`);
			files.push({ name, path, size, sha256 });
			this.#log(`  ${name}: ${(size / 1024 ** 2).toFixed(1)} MB`);
		}
		return files;
	}
}
