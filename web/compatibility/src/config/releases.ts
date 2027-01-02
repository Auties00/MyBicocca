// What is pinned of the older desktop browsers (devices/desktop/releases.lock.json): its shape, and the rules by which
// each release gets its files. src/pins writes the lockfile, src/devices/releases.ts installs from it and says at its
// head where each browser comes from.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { OldBrowser } from './support.ts';

/** A browser or driver that @puppeteer/browsers has the address of, and unpacks. */
export const PuppeteerArtifact = z.object({
	source: z.enum(['chrome', 'chromium', 'chromedriver', 'firefox']),
	buildId: z.string(),
	sha256: z.string()
});
export type PuppeteerArtifact = z.infer<typeof PuppeteerArtifact>;
/** One more archive of an artifact, unpacked into the same folder. */
const Part = z.object({ url: z.string(), sha256: z.string() });
/** A browser or driver downloaded from its own address; `path` is the executable inside the archive. */
const UrlArtifact = z.object({
	url: z.string(),
	sha256: z.string(),
	path: z.string(),
	/** The packages it links to that the runner lacks (a Debian build's libraries), unpacked beside it. */
	with: z.array(Part).optional(),
	/**
	 * Folders of the install searched first for its libraries: it is then started through a launcher
	 * that puts them on LD_LIBRARY_PATH, so that nothing is installed into the system.
	 */
	libraryPath: z.array(z.string()).optional()
});
const Artifact = z.union([PuppeteerArtifact, UrlArtifact]);
export type Artifact = z.infer<typeof Artifact>;

/** An old release of a browser: Selenium's image that carries it (Edge 104–119), or the browser and the driver of its time. */
const Release = z.union([
	z.object({
		version: z.string(),
		/** A Selenium image `name@sha256:…`. */
		image: z.string(),
		/** The image's tag when it was pinned, for people. */
		tag: z.string().optional()
	}),
	z.object({ version: z.string(), browser: Artifact, driver: Artifact })
]);
export type Release = z.infer<typeof Release>;

/** Chrome for Testing's chromedriver for a Chromium milestone. */
const Chromedriver = z.object({ version: z.string(), driver: Artifact });
export type Chromedriver = z.infer<typeof Chromedriver>;

/**
 * Old releases by platform, browser and major version, and `chromedriver` by Chromium milestone
 * alone: the driver of Brave, Vivaldi and Opera, matched to the engine each is built on.
 */
const Lock = z.record(
	z.string(),
	z.object({
		chrome: z.record(z.string(), Release).optional(),
		firefox: z.record(z.string(), Release).optional(),
		msedge: z.record(z.string(), Release).optional(),
		chromedriver: z.record(z.string(), Chromedriver).optional()
	})
);
export type Lock = z.infer<typeof Lock>;

export const LOCK_FILE = fileURLToPath(new URL('../devices/desktop/releases.lock.json', import.meta.url));

/** The lockfile, checked: an entry of the wrong shape fails here, naming it. */
export function readLock(file = LOCK_FILE): Lock {
	const parsed = Lock.safeParse(JSON.parse(readFileSync(file, 'utf8')));
	if (!parsed.success) throw Error(`${file}: ${z.prettifyError(parsed.error)}`);
	return parsed.data;
}

/**
 * Chrome releases taken from Debian's build instead of a Chromium snapshot, by major version. The
 * snapshot where 109 branched draws oklch() and color-mix() and, through its field-trial testing
 * config, the popover attribute: Chrome 109 shipped with none of them, and neither does Debian's
 * 109.0.5414.119. Each comes with the packages of its own Debian release (bullseye) that it, its
 * chromedriver or those packages link to and that neither the runner has nor provisioning installs
 * (`linuxPackages`), as `name=version`; all of them are downloaded from snapshot.debian.org
 * (src/pins/lock.ts). PulseAudio's are beside it, not installed: no other browser is to find them.
 */
export const DEBIAN_CHROMIUM: Readonly<
	Record<number, { version: string; libraries: readonly string[] }>
> = {
	109: {
		version: '109.0.5414.119-1~deb11u1',
		libraries: [
			'libasyncns0=0.8-6+b2',
			'libatomic1=10.2.1-6',
			'libdouble-conversion3=3.1.5-6.1',
			'libevent-2.1-7=2.1.12-stable-1',
			'libflac8=1.3.3-2+deb11u2',
			'libjpeg62-turbo=1:2.0.6-4',
			'libjsoncpp24=1.9.4-4',
			'libminizip1=1.1-8+deb11u1',
			'libnsl2=1.3.0-2',
			'libogg0=1.3.4-0.1',
			'libopenjp2-7=2.4.0-3',
			'libopus0=1.3.1-0.1',
			'libpulse0=14.2-2',
			'libre2-9=20210201+dfsg-1',
			'libsndfile1=1.0.31-2+deb11u2',
			'libtirpc3=1.3.1-1+deb11u1',
			'libvorbis0a=1.3.7-1',
			'libvorbisenc2=1.3.7-1',
			'libwebp6=0.6.1-2.1+deb11u2',
			'libwebpdemux2=0.6.1-2.1+deb11u2',
			'libwoff1=1.0.2-1+b1',
			'libwrap0=7.6.q-31',
			'libxnvctrl0=470.239.06-1',
			'libxslt1.1=1.1.34-4+deb11u1'
		]
	}
};

/** Where Debian's amd64 packages keep their libraries (libpulse one of its own), inside the folder they are unpacked into. */
export const DEBIAN_LIBRARY_PATH = [
	'usr/lib/x86_64-linux-gnu',
	'lib/x86_64-linux-gnu',
	'usr/lib/x86_64-linux-gnu/pulseaudio'
];

/** The oldest Edge any published driver or image drives. */
export const OLDEST_EDGE = 104;

/** How each release of a browser gets its files, by the rules at the head of src/devices/releases.ts. */
export function sourceFor(
	browser: OldBrowser,
	major: number
): 'chrome-for-testing' | 'chromium' | 'debian' | 'firefox' | 'image' | 'package' {
	if (browser === 'firefox') return 'firefox';
	if (browser === 'chrome')
		return major >= 113 ? 'chrome-for-testing' : major in DEBIAN_CHROMIUM ? 'debian' : 'chromium';
	if (major < OLDEST_EDGE) throw Error(`Edge ${major} cannot be driven`);
	return major < 120 ? 'image' : 'package';
}

export function isPuppeteer(artifact: Artifact): artifact is PuppeteerArtifact {
	return 'source' in artifact;
}
