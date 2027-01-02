import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseMaster } from './hls.ts';

/** hls.js as the player meets it: the error handler it is given, and whether it was told to recover. */
const hls = vi.hoisted(() => ({
	onError: undefined as ((event: string, data: object) => void) | undefined,
	onLoaded: undefined as ((event: string, data: object) => void) | undefined,
	recover: vi.fn(),
	load: vi.fn(),
	destroy: vi.fn(),
	loading: true
}));

vi.mock('hls.js', () => ({
	default: class {
		static isSupported = () => true;
		static Events = { ERROR: 'hlsError', FRAG_LOADED: 'hlsFragLoaded' };
		static ErrorTypes = { MEDIA_ERROR: 'mediaError', NETWORK_ERROR: 'networkError' };
		static ErrorDetails = { MANIFEST_INCOMPATIBLE_CODECS_ERROR: 'manifestIncompatibleCodecsError' };
		on(event: string, handler: (event: string, data: object) => void) {
			if (event === 'hlsError') hls.onError = handler;
			else hls.onLoaded = handler;
		}
		levels = [];
		recoverMediaError = hls.recover;
		startLoad = hls.load;
		get loadingEnabled() {
			return hls.loading;
		}
		loadSource() {}
		attachMedia() {}
		destroy = hls.destroy;
	}
}));

const { PlaybackFailure, STALL_LIMIT_S, START_LIMIT_MS, StreamSource, UnsupportedPlayback } =
	await import('./stream.svelte.ts');

const STALL_MS = STALL_LIMIT_S * 1000;

const MASTER = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=460560,RESOLUTION=512x288,CODECS="mp4a.40.5,avc1.420016"
low/index.m3u8
`;

/** A `<video>` as far as a stream uses it. */
class Video extends EventTarget {
	src = '';
	readyState = 0;
	error: { code: number } | null = null;
	paused = false;
	currentTime = 0;
	/** Up to where it is loaded. */
	loaded = 0;
	get buffered() {
		return { length: 1, start: () => 0, end: () => this.loaded };
	}
	pause = vi.fn();
	constructor(private readonly plays = '') {
		super();
	}
	canPlayType() {
		return this.plays;
	}
	refuse(code = 4) {
		this.error = { code };
		this.dispatchEvent(new Event('error'));
	}
	begin() {
		this.readyState = 1;
		this.error = null;
		this.dispatchEvent(new Event('loadedmetadata'));
	}
	removeAttribute() {
		this.src = '';
	}
	load() {}
	async play() {}
}

/** Attaches a stream to a video, by default one that plays no HLS of its own, and lists what `onfail` hears. */
async function attach(video = new Video()) {
	const failures: Error[] = [];
	const onrestart = vi.fn();
	const master = parseMaster(MASTER, 'https://example.org/a.m3u8');
	const source = await StreamSource.attach(video as unknown as HTMLVideoElement, master, '1_x', {
		signal: new AbortController().signal,
		onfail: (error) => failures.push(error),
		onrestart
	});
	return { failures, source, onrestart };
}

describe('StreamSource on hls.js errors', () => {
	beforeEach(() => {
		hls.onError = undefined;
		hls.recover.mockClear();
	});

	it('says the browser cannot play the lessons where it decodes none of the renditions, without recovering', async () => {
		const { failures } = await attach();
		hls.onError!('hlsError', {
			fatal: true,
			type: 'mediaError',
			details: 'manifestIncompatibleCodecsError'
		});
		expect(failures).toHaveLength(1);
		expect(failures[0]).toBeInstanceOf(UnsupportedPlayback);
		expect(hls.recover).not.toHaveBeenCalled();
	});

	it('still recovers another fatal media error once, and fails on the second', async () => {
		const { failures } = await attach();
		hls.onError!('hlsError', { fatal: true, type: 'mediaError', details: 'bufferStalledError' });
		expect(hls.recover).toHaveBeenCalledTimes(1);
		expect(failures).toEqual([]);
		hls.onError!('hlsError', { fatal: true, type: 'mediaError', details: 'bufferStalledError' });
		expect(failures).toHaveLength(1);
		expect(failures[0]).toBeInstanceOf(PlaybackFailure);
	});
});

describe('StreamSource in Safari', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal('navigator', { vendor: 'Apple Computer, Inc.' });
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it("goes to the recording's own address where the blob is refused, and says nothing once that plays", async () => {
		const video = new Video('maybe');
		const { failures } = await attach(video);
		expect(video.src).toMatch(/^blob:/);
		video.refuse();
		expect(video.src).toMatch(/^https:.*\/entryId\/1_x\//);
		video.begin();
		vi.advanceTimersByTime(2 * START_LIMIT_MS);
		expect(failures).toEqual([]);
	});

	it("fails, once, where the recording's own address is refused too", async () => {
		const video = new Video('maybe');
		const { failures } = await attach(video);
		video.refuse();
		video.refuse();
		vi.advanceTimersByTime(2 * START_LIMIT_MS);
		expect(failures).toHaveLength(1);
		expect(failures[0]).toBeInstanceOf(PlaybackFailure);
	});

	it('hears nothing more of a video it was taken from', async () => {
		const video = new Video('maybe');
		const { failures, source } = await attach(video);
		source.destroy();
		video.refuse();
		vi.advanceTimersByTime(2 * START_LIMIT_MS);
		expect(failures).toEqual([]);
		expect(video.src).toBe('');
	});
});

/* As kept from Firefox 162 on Android 10: its decoder gave up three times in 1.2 s, and the lesson played. */
describe('a video that breaks off once it has begun', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		hls.recover.mockClear();
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('is loading while hls.js starts it again, with nothing said of a failure', async () => {
		const video = new Video();
		const { failures, source, onrestart } = await attach(video);
		video.begin();
		for (let times = 1; times <= 3; times++) {
			source.broke();
			expect(onrestart).toHaveBeenCalledTimes(times);
			video.begin();
		}
		vi.advanceTimersByTime(2 * START_LIMIT_MS);
		expect(failures).toEqual([]);
		expect(hls.recover).not.toHaveBeenCalled();
	});

	/* As in Chrome 141 with the lesson loaded far ahead: the video says error 3, and hls.js nothing. */
	it('is started again where hls.js does not, three times in a minute, later each time, and fails at once on the next', async () => {
		const video = new Video();
		const { failures, source } = await attach(video);
		video.begin();
		const breaks = () => {
			video.refuse(3);
			source.broke();
		};
		for (const [times, after] of [0, 1000, 3000].entries()) {
			breaks();
			vi.advanceTimersByTime(Math.max(0, after - 1));
			if (after > 0) expect(hls.recover).toHaveBeenCalledTimes(times);
			vi.advanceTimersByTime(1);
			expect(hls.recover).toHaveBeenCalledTimes(times + 1);
			video.begin();
		}
		expect(failures).toEqual([]);
		breaks();
		vi.advanceTimersByTime(0);
		expect(failures).toHaveLength(1);
		vi.advanceTimersByTime(2 * START_LIMIT_MS);
		expect(hls.recover).toHaveBeenCalledTimes(3);
		expect(failures).toHaveLength(1);
		expect(failures[0]).toBeInstanceOf(PlaybackFailure);
	});

	/* Run 52150353281, the same browser: Android had ended its decoder and started it again. */
	it('outlasts four breaks in 1.1 s, the third fatal for hls.js', async () => {
		const video = new Video();
		const { failures, source } = await attach(video);
		const fatal = { fatal: true, type: 'mediaError', details: 'mediaSourceRequiresReset' };
		video.begin();
		for (const [index, pause] of [310, 252, 516, 5000].entries()) {
			video.refuse(3);
			if (index > 1) hls.onError!('hlsError', fatal);
			source.broke();
			if (index < 2) video.begin();
			vi.advanceTimersByTime(pause);
			if (index > 1) expect(hls.recover).toHaveBeenCalledTimes(index - 1);
			video.begin();
		}
		vi.advanceTimersByTime(2 * START_LIMIT_MS);
		expect(failures).toEqual([]);
	});

	/* Loading on after the notice, hls.js started a lesson with a spoilt piece again by itself, for 0.1 s. */
	it('leaves hls.js once it has failed, and not before', async () => {
		hls.destroy.mockClear();
		const video = new Video();
		const { failures, source } = await attach(video);
		for (let times = 1; times <= 4; times++) {
			video.begin();
			expect(failures).toEqual([]);
			expect(hls.destroy).not.toHaveBeenCalled();
			expect(source.over).toBe(false);
			video.refuse(3);
			source.broke();
			vi.advanceTimersByTime(3000);
		}
		expect(failures).toHaveLength(1);
		expect(hls.destroy).toHaveBeenCalledTimes(1);
		expect(source.over).toBe(true);
	});

	it('is paused by the time the student is told, and not when it is started again', async () => {
		hls.destroy.mockClear();
		/* Leaving hls.js empties the video: the player has noted the place by then. */
		hls.destroy.mockImplementationOnce(() => expect(failures).toHaveLength(1));
		const video = new Video();
		const { failures, source } = await attach(video);
		video.begin();
		video.pause.mockImplementation(() => expect(failures).toEqual([]));
		const fatal = { fatal: true, type: 'mediaError', details: 'fragParsingError' };
		hls.onError!('hlsError', fatal);
		expect(video.pause).not.toHaveBeenCalled();
		hls.onError!('hlsError', fatal);
		expect(video.pause).toHaveBeenCalledTimes(1);
		expect(failures).toHaveLength(1);
		source.destroy();
	});

	it('fails on the eleventh break in a minute where hls.js starts it again every time', async () => {
		const video = new Video();
		const { failures, source } = await attach(video);
		for (let times = 1; times <= 11; times++) {
			expect(failures).toEqual([]);
			video.begin();
			source.broke();
			vi.advanceTimersByTime(300);
		}
		expect(failures).toHaveLength(1);
		expect(failures[0]).toBeInstanceOf(PlaybackFailure);
	});

	it.each([
		[false, 1],
		[true, 0]
	])(
		'is loaded again from its place where hls.js has stopped (still loading: %s)',
		async (loading, times) => {
			hls.loading = loading;
			hls.load.mockClear();
			const video = new Video();
			const { source } = await attach(video);
			video.begin();
			video.currentTime = 42;
			video.refuse(3);
			source.broke();
			vi.advanceTimersByTime(0);
			hls.loading = true;
			expect(hls.load).toHaveBeenCalledTimes(times);
			if (times > 0) expect(hls.load).toHaveBeenCalledWith(42);
		}
	);

	it('is started again as often as before once a minute has passed', async () => {
		const video = new Video();
		const { failures, source } = await attach(video);
		for (let times = 1; times <= 6; times++) {
			video.begin();
			if (times === 4) vi.advanceTimersByTime(60_000);
			video.refuse(3);
			source.broke();
			vi.advanceTimersByTime(3000);
			expect(hls.recover).toHaveBeenCalledTimes(times);
		}
		expect(failures).toEqual([]);
	});

	it('is not started again once the student has left it', async () => {
		const video = new Video();
		const { source } = await attach(video);
		video.begin();
		video.refuse(3);
		source.broke();
		source.destroy();
		vi.advanceTimersByTime(2 * START_LIMIT_MS);
		expect(hls.recover).not.toHaveBeenCalled();
	});

	it('is a timeout where it does not begin again', async () => {
		const video = new Video();
		const { failures, source } = await attach(video);
		video.begin();
		source.broke();
		vi.advanceTimersByTime(START_LIMIT_MS - 1);
		expect(failures).toEqual([]);
		vi.advanceTimersByTime(1);
		expect(failures).toMatchObject([{ name: 'TimeoutError' }]);
	});

	it('fails at once, and once, where hls.js gives up', async () => {
		const video = new Video();
		const { failures, source } = await attach(video);
		video.begin();
		source.broke();
		const fatal = { fatal: true, type: 'mediaError', details: 'mediaSourceRequiresReset' };
		hls.onError!('hlsError', fatal);
		expect(failures).toEqual([]);
		hls.onError!('hlsError', fatal);
		vi.advanceTimersByTime(2 * START_LIMIT_MS);
		expect(failures).toHaveLength(1);
		expect(failures[0]).toBeInstanceOf(PlaybackFailure);
	});

	it('fails at once in Safari, which starts nothing again', async () => {
		vi.stubGlobal('navigator', { vendor: 'Apple Computer, Inc.' });
		const video = new Video('maybe');
		const { failures, source, onrestart } = await attach(video);
		video.begin();
		video.refuse(3);
		source.broke();
		expect(onrestart).not.toHaveBeenCalled();
		expect(failures).toHaveLength(1);
		expect(failures[0]).toBeInstanceOf(PlaybackFailure);
	});

	/* The page hears the video's error before the stream does. */
	it("still goes to the recording's own address in Safari where the blob is refused on the way back to automatic", async () => {
		vi.stubGlobal('navigator', { vendor: 'Apple Computer, Inc.' });
		const video = new Video('maybe');
		const { failures, source } = await attach(video);
		video.begin();
		source.select(0);
		video.begin();
		source.select(-1);
		source.broke();
		video.refuse();
		expect(video.src).toMatch(/^https:.*\/entryId\/1_x\//);
		video.begin();
		vi.advanceTimersByTime(2 * START_LIMIT_MS);
		expect(failures).toEqual([]);
	});
});

describe('a video that stands still', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	async function waiting(loaded: number) {
		const video = new Video();
		const attached = await attach(video);
		video.begin();
		video.loaded = loaded;
		video.dispatchEvent(new Event('waiting'));
		return { video, ...attached };
	}

	it('is a timeout where the lesson is loaded, once, and not before its time', async () => {
		const { video, failures } = await waiting(12);
		vi.advanceTimersByTime(STALL_MS - 1);
		video.dispatchEvent(new Event('waiting'));
		expect(failures).toEqual([]);
		vi.advanceTimersByTime(1);
		expect(failures).toMatchObject([{ name: 'TimeoutError' }]);
		expect(video.pause).toHaveBeenCalled();
		video.dispatchEvent(new Event('waiting'));
		vi.advanceTimersByTime(3 * STALL_MS);
		expect(failures).toHaveLength(1);
	});

	const comes = (start: number, end: number) =>
		hls.onLoaded!('hlsFragLoaded', { frag: { start, end } });

	/* As in Firefox 162 with every piece spoilt: it waits at 0 with no error, and nothing is loaded. */
	it('is a timeout where the browser has thrown away what came', async () => {
		const { failures } = await waiting(0);
		comes(0, 6);
		comes(6, 12);
		vi.advanceTimersByTime(STALL_MS - 1);
		expect(failures).toEqual([]);
		vi.advanceTimersByTime(1);
		expect(failures).toMatchObject([{ name: 'TimeoutError' }]);
	});

	it('has its full time from when the network has brought what follows', async () => {
		const { video, failures } = await waiting(5.8);
		video.currentTime = 5.6;
		comes(0, 6);
		vi.advanceTimersByTime(3 * STALL_MS);
		comes(6, 12);
		vi.advanceTimersByTime(STALL_MS - 1);
		expect(failures).toEqual([]);
		vi.advanceTimersByTime(1);
		expect(failures).toHaveLength(1);
	});

	it.each(['a jump', 'another quality'])('waits for the network again after %s', async (what) => {
		const { video, failures, source } = await waiting(0);
		comes(0, 6);
		if (what === 'a jump') video.dispatchEvent(new Event('seeking'));
		else source.select(0);
		vi.advanceTimersByTime(3 * STALL_MS);
		expect(failures).toEqual([]);
	});

	it('is left to wait where the network brings nothing', async () => {
		const { video, failures } = await waiting(0.5);
		vi.advanceTimersByTime(3 * STALL_MS);
		expect(failures).toEqual([]);
		video.loaded = 12;
		vi.advanceTimersByTime(STALL_MS);
		expect(failures).toHaveLength(1);
	});

	it('has its full time again at another place', async () => {
		const { video, failures } = await waiting(12);
		vi.advanceTimersByTime(STALL_MS - 1);
		video.currentTime = 4;
		vi.advanceTimersByTime(STALL_MS);
		expect(failures).toEqual([]);
		vi.advanceTimersByTime(1);
		expect(failures).toHaveLength(1);
	});

	it.each(['playing', 'pause', 'emptied'])('is forgotten on "%s"', async (event) => {
		const { video, failures } = await waiting(12);
		video.dispatchEvent(new Event(event));
		vi.advanceTimersByTime(3 * STALL_MS);
		expect(failures).toEqual([]);
	});

	/* A browser may say that it waits after the lesson was paused in a jump. */
	it('is left alone while the lesson is paused', async () => {
		const { video, failures } = await waiting(12);
		video.paused = true;
		vi.advanceTimersByTime(3 * STALL_MS);
		video.dispatchEvent(new Event('waiting'));
		video.paused = false;
		vi.advanceTimersByTime(3 * STALL_MS);
		expect(failures).toEqual([]);
		video.dispatchEvent(new Event('waiting'));
		vi.advanceTimersByTime(STALL_MS);
		expect(failures).toHaveLength(1);
	});

	it('is forgotten once the student has left it', async () => {
		const { failures, source } = await waiting(12);
		source.destroy();
		vi.advanceTimersByTime(3 * STALL_MS);
		expect(failures).toEqual([]);
	});
});

describe('a stream that does not begin', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it.each([
		['in Safari', 'Apple Computer, Inc.'],
		['through hls.js', 'Google Inc.']
	])('is a timeout %s, and not before its time', async (_, vendor) => {
		vi.stubGlobal('navigator', { vendor });
		const { failures } = await attach(new Video('maybe'));
		vi.advanceTimersByTime(START_LIMIT_MS - 1);
		expect(failures).toEqual([]);
		vi.advanceTimersByTime(1);
		expect(failures.map((error) => error.name)).toEqual(['TimeoutError']);
	});

	it('goes on loading through hls.js after that: it may still begin', async () => {
		hls.destroy.mockClear();
		const { failures, source } = await attach();
		vi.advanceTimersByTime(START_LIMIT_MS);
		expect(failures).toMatchObject([{ name: 'TimeoutError' }]);
		expect(hls.destroy).not.toHaveBeenCalled();
		expect(source.over).toBe(false);
	});

	it('still goes to the other address when the blob is refused later', async () => {
		vi.stubGlobal('navigator', { vendor: 'Apple Computer, Inc.' });
		const video = new Video('maybe');
		await attach(video);
		vi.advanceTimersByTime(START_LIMIT_MS);
		video.refuse();
		expect(video.src).toMatch(/^https:/);
	});
});
