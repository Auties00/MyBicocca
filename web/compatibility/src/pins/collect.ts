// Every pinned download, from the places that hold them: the desktop lockfile, the Windows virtual
// display's pins, the Android and iOS pin tables, and the Gradle wrapper of the in-app test apps.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Browser, BrowserPlatform, getDownloadUrl } from '@puppeteer/browsers';
import { allPins, GECKODRIVER, type Pin } from '../devices/android/pins.ts';
import { isPuppeteer, readLock, type Artifact, type Lock, type PuppeteerArtifact } from '../devices/desktop/releases.ts';
import { VIRTUAL_DISPLAY } from '../devices/desktop/pins.ts';
import { PACKAGES } from '../devices/ios/versions.ts';

export const GRADLE_WRAPPER = fileURLToPath(
	new URL('../devices/android/apps/gradle/wrapper/gradle-wrapper.properties', import.meta.url)
);

/** Something published that confirms a pin, small enough to fetch whole. */
export type Evidence =
	/** A file holding the SHA-256 (and maybe the file name): Opera's `.sha256sum`, Gradle's `.sha256`. */
	| { kind: 'listed-hash'; url: string }
	/** A `SHA256SUMS` list, `<hash>  <name>` per line: Firefox's releases. */
	| { kind: 'sums'; url: string; name: string }
	/** A Debian `Packages` index with each file's SHA256 and Size: Microsoft's Edge repository. */
	| { kind: 'package-index'; url: string; filename: string };

interface Common {
	/** For the report: `desktop linux chrome 128 browser`. */
	id: string;
	/** The file that holds the pin, relative to web/compatibility/src. */
	source: string;
}
export type Pinned =
	| (Common & { kind: 'url'; url: string; sha256?: string; size?: number; evidence?: Evidence })
	/** APKMirror signs a fresh link per visit: the page is what is pinned, with the hash it shows. */
	| (Common & { kind: 'apkmirror'; page: string; sha256: string })
	/**
	 * A Google Play release: its base APK and splits, which only the R2 mirror serves to the jobs
	 * (Google Play's token dispenser refuses GitHub's runners).
	 */
	| (Common & {
			kind: 'play';
			package: string;
			versionCode: number;
			files: ReadonlyArray<{ name: string; sha256: string; size: number }>;
	  })
	/** A Docker image by digest, asked of the registry. */
	| (Common & { kind: 'image'; repository: string; digest: string });

const LOCK_SOURCE = 'devices/desktop/releases.lock.json';
export const WINDOWS_SOURCE = 'devices/desktop/pins.ts';
export const ANDROID_SOURCE = 'devices/android/pins.ts';
export const IOS_SOURCE = 'devices/ios/versions.ts';
export const GRADLE_SOURCE = 'devices/android/apps/gradle/wrapper/gradle-wrapper.properties';

const PUPPETEER: Record<PuppeteerArtifact['source'], Browser> = {
	chrome: Browser.CHROME,
	chromium: Browser.CHROMIUM,
	chromedriver: Browser.CHROMEDRIVER,
	firefox: Browser.FIREFOX
};
const PLATFORMS: Record<string, BrowserPlatform> = { linux: BrowserPlatform.LINUX };

/** The address an artifact is downloaded from: @puppeteer/browsers' own for those it installs. */
function artifactUrl(artifact: Artifact, platform: string): string {
	if (!isPuppeteer(artifact)) return artifact.url;
	const target = PLATFORMS[platform];
	if (!target) throw Error(`releases.lock.json names platform ${platform}, which pins.ts cannot resolve`);
	return getDownloadUrl(PUPPETEER[artifact.source], target, artifact.buildId).href;
}

/** What the publisher declares about an address, where it declares it in a small file. */
export function evidenceFor(url: string): Evidence | undefined {
	const firefox = /^(https:\/\/archive\.mozilla\.org\/pub\/firefox\/releases\/[^/]+\/)(.+)$/.exec(url);
	if (firefox) return { kind: 'sums', url: firefox[1] + 'SHA256SUMS', name: firefox[2] };
	const edge = /^(https:\/\/packages\.microsoft\.com\/repos\/edge\/)(pool\/.+)$/.exec(url);
	if (edge)
		return {
			kind: 'package-index',
			url: edge[1] + 'dists/stable/main/binary-amd64/Packages',
			filename: edge[2]
		};
	if (/^https:\/\/get\.geo\.opera\.com\/pub\/opera\/android\/.+\.apk$/.test(url))
		return { kind: 'listed-hash', url: url + '.sha256sum' };
	if (/^https:\/\/services\.gradle\.org\/distributions\/.+\.zip$/.test(url))
		return { kind: 'listed-hash', url: url + '.sha256' };
	return undefined;
}

const urlPin = (id: string, source: string, url: string, sha256?: string, size?: number): Pinned => {
	const evidence = evidenceFor(url);
	return {
		kind: 'url',
		id,
		source,
		url,
		...(sha256 ? { sha256: sha256.toLowerCase() } : {}),
		...(size ? { size } : {}),
		...(evidence ? { evidence } : {})
	};
};

/** Every browser, driver and image in the desktop lockfile. */
export function desktopPins(lock: Lock): Pinned[] {
	const out: Pinned[] = [];
	for (const [platform, browsers] of Object.entries(lock))
		for (const [browser, releases] of Object.entries(browsers ?? {}))
			for (const [major, release] of Object.entries(releases ?? {})) {
				const id = `desktop ${platform} ${browser} ${major}`;
				if (release.image) {
					const [repository, digest] = release.image.split('@');
					if (!repository || !digest?.startsWith('sha256:'))
						throw Error(`${id}: image ${release.image} is not name@sha256:…`);
					out.push({ kind: 'image', id: `${id} image`, source: LOCK_SOURCE, repository, digest });
				}
				for (const role of ['browser', 'driver'] as const) {
					const artifact = release[role];
					if (!artifact) continue;
					out.push(urlPin(`${id} ${role}`, LOCK_SOURCE, artifactUrl(artifact, platform), artifact.sha256));
					// The packages unpacked beside it, each by its own file name.
					if (!isPuppeteer(artifact))
						for (const part of artifact.with ?? [])
							out.push(urlPin(`${id} ${role} ${decodeURIComponent(part.url.split('/').at(-1)!)}`, LOCK_SOURCE, part.url, part.sha256));
				}
			}
	return out;
}

/** The virtual display Windows provisioning installs: nefcon, the driver of each architecture, its settings. */
function windowsPins(pins: typeof VIRTUAL_DISPLAY): Pinned[] {
	return [
		urlPin('windows nefcon', WINDOWS_SOURCE, pins.nefcon.url, pins.nefcon.sha256),
		...Object.entries(pins.driver).map(([arch, pin]) =>
			urlPin(`windows virtual display driver ${arch}`, WINDOWS_SOURCE, pin.url, pin.sha256)
		),
		urlPin('windows virtual display settings', WINDOWS_SOURCE, pins.settings.url, pins.settings.sha256)
	];
}

/** Every APK the Android jobs install, and their geckodrivers. */
function androidPins(
	pins: readonly Pin[],
	geckodrivers: Readonly<Record<string, { url: string; sha256: string }>>
): Pinned[] {
	const out: Pinned[] = pins.map((pin): Pinned => {
		const id = `android ${pin.what}`;
		switch (pin.source.kind) {
			case 'apkmirror':
				return { kind: 'apkmirror', id, source: ANDROID_SOURCE, page: pin.source.page, sha256: pin.sha256.toLowerCase() };
			case 'play':
				return {
					kind: 'play',
					id,
					source: ANDROID_SOURCE,
					package: pin.source.package,
					versionCode: pin.source.versionCode,
					files: (pin.files ?? []).map(({ name, sha256, size }) => ({ name, sha256: sha256.toLowerCase(), size }))
				};
			case 'direct':
				return urlPin(id, ANDROID_SOURCE, pin.source.url, pin.sha256);
		}
	});
	for (const [version, driver] of Object.entries(geckodrivers))
		out.push(urlPin(`android geckodriver ${version}`, ANDROID_SOURCE, driver.url, driver.sha256));
	return out;
}

/** The iOS runtimes downloaded as disk images: their size is pinned, their signature checked on use. */
function iosPins(packages: Readonly<Record<string, { url: string; size: number }>>): Pinned[] {
	return Object.entries(packages).map(([version, pkg]) =>
		urlPin(`ios runtime ${version}`, IOS_SOURCE, pkg.url, undefined, pkg.size)
	);
}

/** A `.properties` file's values, with its escapes (`https\://`) undone. */
export function parseProperties(text: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim();
		if (!line || line.startsWith('#') || line.startsWith('!')) continue;
		const at = line.search(/[=:]/);
		if (at < 0) continue;
		out[line.slice(0, at).trim()] = line.slice(at + 1).trim().replace(/\\(.)/g, '$1');
	}
	return out;
}

/** The Gradle distribution the in-app test apps' wrapper downloads, with its pinned SHA-256. */
export function gradlePin(properties: string): Pinned {
	const values = parseProperties(properties);
	const url = values.distributionUrl;
	if (!url) throw Error('gradle-wrapper.properties names no distributionUrl');
	if (!values.distributionSha256Sum) throw Error('gradle-wrapper.properties pins no distributionSha256Sum');
	return urlPin('gradle wrapper distribution', GRADLE_SOURCE, url, values.distributionSha256Sum);
}

interface Sources {
	lock: Lock;
	windows: typeof VIRTUAL_DISPLAY;
	android: readonly Pin[];
	geckodrivers: Readonly<Record<string, { url: string; sha256: string }>>;
	ios: Readonly<Record<string, { url: string; size: number }>>;
	gradle: string;
}

export function readSources(): Sources {
	return {
		lock: readLock(),
		windows: VIRTUAL_DISPLAY,
		android: allPins(),
		geckodrivers: GECKODRIVER,
		ios: PACKAGES,
		gradle: readFileSync(GRADLE_WRAPPER, 'utf8')
	};
}

export function collectPins(sources: Sources = readSources()): Pinned[] {
	return [
		...desktopPins(sources.lock),
		...windowsPins(sources.windows),
		...androidPins(sources.android, sources.geckodrivers),
		...iosPins(sources.ios),
		gradlePin(sources.gradle)
	];
}
