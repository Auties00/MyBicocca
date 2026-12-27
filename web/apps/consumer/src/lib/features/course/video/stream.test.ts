import { beforeEach, describe, expect, it, vi } from 'vitest';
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

const { PlaybackFailure, StreamSource, UnsupportedPlayback } = await import('./stream.svelte.ts');

const MASTER = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=460560,RESOLUTION=512x288,CODECS="mp4a.40.5,avc1.420016"
low/index.m3u8
`;

/** Attaches a stream to a video that plays no HLS of its own, and lists what `onfail` hears. */
async function attach() {
	const failures: Error[] = [];
	const video = { canPlayType: () => '' } as unknown as HTMLVideoElement;
	const master = parseMaster(MASTER, 'https://example.org/a.m3u8');
	await StreamSource.attach(video, master, '1_x', {
		signal: new AbortController().signal,
		onfail: (error) => failures.push(error)
	});
	return failures;
}

describe('StreamSource on hls.js errors', () => {
	beforeEach(() => {
		hls.onError = undefined;
		hls.recover.mockClear();
	});

	it('says the browser cannot play the lessons where it decodes none of the renditions, without recovering', async () => {
		const failures = await attach();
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
		const failures = await attach();
		hls.onError!('hlsError', { fatal: true, type: 'mediaError', details: 'bufferStalledError' });
		expect(hls.recover).toHaveBeenCalledTimes(1);
		expect(failures).toEqual([]);
		hls.onError!('hlsError', { fatal: true, type: 'mediaError', details: 'bufferStalledError' });
		expect(failures).toHaveLength(1);
		expect(failures[0]).toBeInstanceOf(PlaybackFailure);
	});
});
