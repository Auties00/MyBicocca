import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseMaster } from './hls.ts';

/** hls.js as the player meets it: the error handler it is given, and whether it was told to recover. */
const hls = vi.hoisted(() => ({
	onError: undefined as ((event: string, data: object) => void) | undefined,
	recover: vi.fn()
}));

vi.mock('hls.js', () => ({
	default: class {
		static isSupported = () => true;
		static Events = { ERROR: 'hlsError' };
		static ErrorTypes = { MEDIA_ERROR: 'mediaError', NETWORK_ERROR: 'networkError' };
		static ErrorDetails = { MANIFEST_INCOMPATIBLE_CODECS_ERROR: 'manifestIncompatibleCodecsError' };
		on(_event: string, handler: (event: string, data: object) => void) {
			hls.onError = handler;
		}
		recoverMediaError = hls.recover;
		loadSource() {}
		attachMedia() {}
	}
}));

const { PlaybackFailure, START_LIMIT_MS, StreamSource, UnsupportedPlayback } =
	await import('./stream.svelte.ts');

const MASTER = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=460560,RESOLUTION=512x288,CODECS="mp4a.40.5,avc1.420016"
low/index.m3u8
`;

/** A `<video>` as far as a stream uses it. */
class Video extends EventTarget {
	src = '';
	readyState = 0;
	error: { code: number } | null = null;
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
		this.dispatchEvent(new Event('loadedmetadata'));
	}
	removeAttribute() {
		this.src = '';
	}
	load() {}
}

/** Attaches a stream to a video, by default one that plays no HLS of its own, and lists what `onfail` hears. */
async function attach(video = new Video()) {
	const failures: Error[] = [];
	const master = parseMaster(MASTER, 'https://example.org/a.m3u8');
	const source = await StreamSource.attach(video as unknown as HTMLVideoElement, master, '1_x', {
		signal: new AbortController().signal,
		onfail: (error) => failures.push(error)
	});
	return { failures, source };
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

	it('still goes to the other address when the blob is refused later', async () => {
		vi.stubGlobal('navigator', { vendor: 'Apple Computer, Inc.' });
		const video = new Video('maybe');
		await attach(video);
		vi.advanceTimersByTime(START_LIMIT_MS);
		video.refuse();
		expect(video.src).toMatch(/^https:/);
	});
});
