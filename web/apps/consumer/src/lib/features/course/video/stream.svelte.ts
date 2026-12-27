import type Hls from 'hls.js';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { parseMaster, writeMaster, type MasterPlaylist } from './hls.ts';

/** Bicocca's Kaltura partner. */
const PARTNER = 2351962;

/** The entry's master playlist on Kaltura's CDN. */
function hlsUrl(entryId: string): string {
	return `https://cdnapisec.kaltura.com/p/${PARTNER}/sp/${PARTNER}00/playManifest/entryId/${encodeURIComponent(entryId)}/protocol/https/format/applehttp/a.m3u8`;
}

/**
 * A frame of the recording, public: no token, no session. The demo's recordings play a public
 * test stream that has no frames on Kaltura, so they have none.
 */
export function thumbnailUrl(
	scope: SessionScope | undefined,
	entryId: string | null | undefined,
	width = 640
): string | undefined {
	if (scope === undefined || __DEMO__ || !entryId) return undefined;
	return `https://cdnapisec.kaltura.com/p/${PARTNER}/thumbnail/entry_id/${encodeURIComponent(entryId)}/width/${width}`;
}

/**
 * The entry's renditions, read fresh on every play: Kaltura signs the variant addresses for
 * about a day. A withdrawn entry answers 404.
 */
export async function loadMaster(scope: SessionScope, entryId: string): Promise<MasterPlaylist> {
	const text = await scope.api.kaltura.playback.getHlsPlaylist(PARTNER, entryId);
	return parseMaster(text, hlsUrl(entryId));
}

/**
 * Where a native player that refuses the blob goes instead. The demo's recordings all play one stream
 * (lib/demo/fixtures/kaltura/playback.course.ts: the open test stream, or `VITE_DEMO_STREAM`), which
 * Kaltura knows nothing of.
 */
function fallbackUrl(entryId: string): string {
	if (!__DEMO__) return hlsUrl(entryId);
	const named = import.meta.env.VITE_DEMO_STREAM;
	const stream = named
		? new URL(named, location.href).href.replace(/\/$/, '')
		: 'https://test-streams.mux.dev/x36xhzz';
	return `${stream}/x36xhzz.m3u8`;
}

/**
 * The browser plays HLS neither natively nor through Media Source Extensions, or decodes none of the
 * stream's renditions.
 */
export class UnsupportedPlayback extends Error {
	constructor() {
		super('This browser plays no HLS');
		this.name = 'UnsupportedPlayback';
	}
}

/** A fatal error hls.js gave up on. */
export class PlaybackFailure extends Error {
	constructor(detail: string) {
		super(`HLS playback failed: ${detail}`);
		this.name = 'PlaybackFailure';
	}
}

/** How long a stream may take to begin before the student is told, as long as a request may take. */
export const START_LIMIT_MS = 30_000;

/**
 * A stream playing in a `<video>`: natively in Safari, else through hls.js, loaded on demand. Others
 * say they play HLS too, but Firefox on Android never gets past loading a blob and Chrome there
 * refuses it: their own player is only for a browser hls.js can't use. The master is played from a
 * blob, so the demo's and the live playlist take the same path; a native player that refuses blobs
 * falls back to the recording's own address (fallbackUrl). A quality is pinned by playing that rendition alone (natively)
 * or by locking hls.js on its level.
 */
export class StreamSource {
	/** -1 for automatic, else the index of the pinned rendition (highest bitrate first). */
	quality = $state(-1);
	readonly master: MasterPlaylist;

	readonly #video: HTMLVideoElement;
	readonly #blob: string;
	readonly #fallback: string;
	readonly #onfail: (error: Error) => void;
	/** Aborted once the stream has begun, or failed for good. */
	#starting = new AbortController();
	#hls: Hls | undefined;

	private constructor(
		video: HTMLVideoElement,
		master: MasterPlaylist,
		fallback: string,
		onfail: (error: Error) => void
	) {
		this.#video = video;
		this.master = master;
		this.#fallback = fallback;
		this.#onfail = onfail;
		this.#blob = URL.createObjectURL(
			new Blob([writeMaster(master, master.renditions)], { type: 'application/vnd.apple.mpegurl' })
		);
	}

	/**
	 * Plays `master` in `video`. Rejects with `UnsupportedPlayback` where no HLS plays, with the
	 * signal's reason once it aborts before the video is touched. `onfail` hears of a failure the
	 * stream doesn't recover from, and of one that hasn't begun in START_LIMIT_MS: it may still begin.
	 */
	static async attach(
		video: HTMLVideoElement,
		master: MasterPlaylist,
		entryId: string,
		{ signal, onfail }: { signal: AbortSignal; onfail: (error: Error) => void }
	): Promise<StreamSource> {
		const native = () => {
			const source = new StreamSource(video, master, fallbackUrl(entryId), onfail);
			source.#play(source.#blob);
			return source;
		};
		const playsHls = video.canPlayType('application/vnd.apple.mpegurl') !== '';
		if (playsHls && navigator.vendor.startsWith('Apple')) return native();
		const { default: Hls } = await import('hls.js');
		signal.throwIfAborted();
		if (!Hls.isSupported()) {
			if (playsHls) return native();
			throw new UnsupportedPlayback();
		}
		const source = new StreamSource(video, master, fallbackUrl(entryId), onfail);
		const hls = new Hls();
		let recovered = false;
		hls.on(Hls.Events.ERROR, (_event, data) => {
			if (!data.fatal) return;
			/* No decoder for any rendition (a Chromium without H.264): hls.js says so once, and recovering
			   would load nothing more, so the player would show its spinner for ever. */
			if (data.details === Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR)
				source.#fail(new UnsupportedPlayback());
			else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) {
				recovered = true;
				hls.recoverMediaError();
			} else source.#fail(new PlaybackFailure(data.details));
		});
		source.#awaitStart();
		hls.loadSource(source.#blob);
		hls.attachMedia(video);
		source.#hls = hls;
		return source;
	}

	#play(url: string): void {
		const video = this.#video;
		video.addEventListener(
			'error',
			() => {
				if (video.src === this.#blob) video.src = this.#fallback;
				else this.#fail(new PlaybackFailure(`media error ${video.error?.code}`));
			},
			{ signal: this.#awaitStart() }
		);
		video.src = url;
	}

	/** Watches a stream begin; the signal aborts once it has, or once it has failed. */
	#awaitStart(): AbortSignal {
		this.#starting.abort();
		const starting = new AbortController();
		this.#starting = starting;
		const { signal } = starting;
		const late = setTimeout(
			() => this.#onfail(new DOMException('The stream has not begun', 'TimeoutError')),
			START_LIMIT_MS
		);
		signal.addEventListener('abort', () => clearTimeout(late));
		this.#video.addEventListener('loadedmetadata', () => starting.abort(), { signal });
		return signal;
	}

	#fail(error: Error): void {
		this.#starting.abort();
		this.#onfail(error);
	}

	/** Pins rendition `index`, or goes back to automatic with -1, keeping the place. */
	select(index: number): void {
		if (index === this.quality) return;
		this.quality = index;
		const hls = this.#hls;
		if (hls !== undefined) {
			const bandwidth = this.master.renditions[index]?.bandwidth;
			hls.currentLevel =
				index < 0 ? -1 : hls.levels.findIndex((level) => level.bitrate === bandwidth);
			return;
		}
		const video = this.#video;
		const { currentTime, paused, playbackRate } = video;
		video.addEventListener(
			'loadedmetadata',
			() => {
				video.currentTime = currentTime;
				video.playbackRate = playbackRate;
				if (!paused) void video.play().catch(() => undefined);
			},
			{ once: true }
		);
		this.#play(index < 0 ? this.#blob : this.master.renditions[index].uri);
	}

	destroy(): void {
		this.#starting.abort();
		this.#hls?.destroy();
		this.#video.removeAttribute('src');
		this.#video.load();
		URL.revokeObjectURL(this.#blob);
	}
}
