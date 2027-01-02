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
 * How long after a break the stream is started again, the first, second and third time in a minute;
 * then the student is told. It broke four times in the second after Android had ended its decoder.
 */
const MEND_AFTER_MS = [0, 1000, 3000];

/** How often it may break in a minute, also where hls.js starts it again by itself: that has no end. */
const BREAKS = 10;

/** Those of `times` that lie within the last minute. */
function lately(times: number[]): number[] {
	return times.filter((at) => Date.now() - at < 60_000);
}

/** How long a video may stand still though the network has brought what follows. */
export const STALL_LIMIT_S = 30;

/** What a stream tells the player of itself. */
interface StreamEvents {
	/** It failed for good, or has not begun in START_LIMIT_MS: then it may still begin. */
	onfail: (error: Error) => void;
	/** It broke off and is being started again. */
	onrestart: () => void;
}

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
	readonly #events: StreamEvents;
	/** Aborted once the stream has begun, or failed for good. */
	#starting = new AbortController();
	#hls: Hls | undefined;
	/** When the stream broke off, and when it was started again here. */
	#breaks: number[] = [];
	#mends: number[] = [];
	/** The pieces hls.js has brought since the last jump. */
	#came: { start: number; end: number }[] = [];
	#mending: ReturnType<typeof setTimeout> | undefined;
	/** Aborted once the stream has failed for good, or was left. */
	readonly #watching = new AbortController();

	private constructor(
		video: HTMLVideoElement,
		master: MasterPlaylist,
		fallback: string,
		events: StreamEvents
	) {
		this.#video = video;
		this.master = master;
		this.#fallback = fallback;
		this.#events = events;
		this.#blob = URL.createObjectURL(
			new Blob([writeMaster(master, master.renditions)], { type: 'application/vnd.apple.mpegurl' })
		);
		this.#watchStalls();
	}

	/**
	 * Plays `master` in `video`. Rejects with `UnsupportedPlayback` where no HLS plays, with the
	 * signal's reason once it aborts before the video is touched.
	 */
	static async attach(
		video: HTMLVideoElement,
		master: MasterPlaylist,
		entryId: string,
		{ signal, ...events }: StreamEvents & { signal: AbortSignal }
	): Promise<StreamSource> {
		const native = () => {
			const source = new StreamSource(video, master, fallbackUrl(entryId), events);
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
		const source = new StreamSource(video, master, fallbackUrl(entryId), events);
		const hls = new Hls();
		hls.on(Hls.Events.ERROR, (_event, data) => {
			if (!data.fatal) return;
			/* No decoder for any rendition (a Chromium without H.264): hls.js says so once, and recovering
			   would load nothing more, so the player would show its spinner for ever. */
			if (data.details === Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR)
				return source.#fail(new UnsupportedPlayback());
			const media = data.type === Hls.ErrorTypes.MEDIA_ERROR;
			/* The video says itself that it broke off: broke() answers. */
			if (media && video.error !== null) return;
			if (media && lately(source.#mends).length === 0) source.#mend();
			else source.#fail(new PlaybackFailure(data.details));
		});
		hls.on(Hls.Events.FRAG_LOADED, (_event, { frag }) => {
			source.#came.push({ start: frag.start, end: frag.end });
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
			() => this.#events.onfail(new DOMException('The stream has not begun', 'TimeoutError')),
			START_LIMIT_MS
		);
		signal.addEventListener('abort', () => clearTimeout(late));
		this.#video.addEventListener('loadedmetadata', () => starting.abort(), { signal });
		return signal;
	}

	/**
	 * Firefox says nothing of pieces it can't decode: it throws them away and waits for ever, and
	 * hls.js, which has brought them all, falls silent. Seconds are counted here, not taken from the
	 * clock: a computer may sleep meanwhile.
	 */
	#watchStalls(): void {
		const video = this.#video;
		const { signal } = this.#watching;
		let stalled: ReturnType<typeof setInterval> | undefined;
		const stop = () => {
			clearInterval(stalled);
			stalled = undefined;
		};
		const watch = () => {
			if (video.paused || stalled !== undefined) return;
			let at = video.currentTime;
			let seconds = 0;
			stalled = setInterval(() => {
				if (video.paused) return stop();
				const waits = video.currentTime === at && this.#cameFor(at);
				at = video.currentTime;
				seconds = waits ? seconds + 1 : 0;
				if (seconds < STALL_LIMIT_S) return;
				this.#fail(new DOMException('The stream stands still', 'TimeoutError'));
			}, 1000);
		};
		video.addEventListener('waiting', watch, { signal });
		for (const event of ['playing', 'pause', 'emptied'])
			video.addEventListener(event, stop, { signal });
		for (const event of ['seeking', 'emptied'])
			video.addEventListener(event, () => (this.#came = []), { signal });
		signal.addEventListener('abort', stop);
	}

	/** Whether the network has brought what follows `at`: with less than a second, it may still wait for it. */
	#cameFor(at: number): boolean {
		const { buffered } = this.#video;
		for (let i = 0; i < buffered.length; i++)
			if (buffered.start(i) <= at && buffered.end(i) > at + 1) return true;
		return this.#came.some(({ start, end }) => start <= at + 1 && end > at + 1);
	}

	#fail(error: Error): void {
		clearTimeout(this.#mending);
		this.#watching.abort();
		this.#starting.abort();
		/* What is still loaded would play on behind the notice. */
		this.#video.pause();
		this.#events.onfail(error);
		/* It would load on, and starts the video by itself where it was just joining it again. */
		this.#hls?.destroy();
	}

	/**
	 * For a video that breaks off, as where Android takes its decoder away. A native player is not
	 * started again, and while its stream begins #play answers.
	 */
	broke(): void {
		const lost = () => new PlaybackFailure(`media error ${this.#video.error?.code}`);
		if (this.#hls === undefined) {
			if (this.#starting.signal.aborted) this.#fail(lost());
			return;
		}
		this.#breaks = [...lately(this.#breaks), Date.now()];
		if (this.#breaks.length > BREAKS) return this.#fail(lost());
		this.#awaitStart();
		this.#events.onrestart();
		/* hls.js starts it again by itself only where the browser closed the source, or once it adds more
		   to it: with the lesson loaded far ahead it does nothing. */
		clearTimeout(this.#mending);
		const after = MEND_AFTER_MS.at(lately(this.#mends).length);
		this.#mending = setTimeout(() => {
			if (this.#video.error === null) return;
			if (after === undefined) this.#fail(lost());
			else this.#mend();
		}, after);
	}

	/** Has hls.js start the stream again at its place. */
	#mend(): void {
		const hls = this.#hls;
		if (hls === undefined) return;
		this.#mends = [...lately(this.#mends), Date.now()];
		const at = this.#video.currentTime;
		hls.recoverMediaError();
		/* After an error it calls fatal, hls.js has stopped loading and wouldn't begin again. */
		if (!hls.loadingEnabled) hls.startLoad(at);
	}

	/** Whether it has failed for good; a notice that it hasn't begun yet is not that. */
	get over(): boolean {
		return this.#watching.signal.aborted;
	}

	/** Pins rendition `index`, or goes back to automatic with -1, keeping the place. */
	select(index: number): void {
		if (index === this.quality) return;
		this.quality = index;
		const hls = this.#hls;
		if (hls !== undefined) {
			this.#came = [];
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
		clearTimeout(this.#mending);
		this.#watching.abort();
		this.#starting.abort();
		this.#hls?.destroy();
		this.#video.removeAttribute('src');
		this.#video.load();
		URL.revokeObjectURL(this.#blob);
	}
}
