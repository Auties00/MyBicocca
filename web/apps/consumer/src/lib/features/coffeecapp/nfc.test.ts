import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NfcError, readTagUid } from './nfc.ts';
import { TAG_URL_PREFIX } from './model.ts';

/** The NDEFReader Chrome on Android has, with a hand to present tags to it. */
class FakeReader extends EventTarget {
	static last: FakeReader | null = null;
	static scanError: unknown = null;
	signal: AbortSignal | undefined;

	constructor() {
		super();
		FakeReader.last = this;
	}

	async scan(options?: { signal?: AbortSignal }) {
		if (FakeReader.scanError) throw FakeReader.scanError;
		this.signal = options?.signal;
	}

	present(reading: { serialNumber?: string; url?: string }) {
		const event = Object.assign(new Event('reading'), {
			serialNumber: reading.serialNumber,
			message: {
				records: reading.url
					? [
							{
								recordType: 'url',
								data: new DataView(new TextEncoder().encode(reading.url).buffer)
							}
						]
					: []
			}
		});
		this.dispatchEvent(event);
	}
}

beforeEach(() => {
	FakeReader.last = null;
	FakeReader.scanError = null;
	vi.stubGlobal('window', { NDEFReader: FakeReader });
});

afterEach(() => vi.unstubAllGlobals());

const scanning = async (signal = new AbortController().signal) => {
	const uid = readTagUid(signal);
	await Promise.resolve();
	return { uid, reader: FakeReader.last! };
};

describe('readTagUid', () => {
	it('reads the fob’s serial, then lets go of the radio', async () => {
		const { uid, reader } = await scanning();
		reader.present({ serialNumber: '04:a1:b2:c3' });
		await expect(uid).resolves.toBe('04A1B2C3');
		expect(reader.signal?.aborted).toBe(true);
	});

	it('falls back to the tag URL when the serial is hidden, and skips other tags', async () => {
		const { uid, reader } = await scanning();
		reader.present({ url: 'https://example.com/not-a-fob' });
		reader.present({ url: `${TAG_URL_PREFIX}04A1B2C3D4E5F6` });
		await expect(uid).resolves.toBe('04A1B2C3D4E5F6');
	});

	it('stops when the caller gives up', async () => {
		const controller = new AbortController();
		const { uid, reader } = await scanning(controller.signal);
		controller.abort(new DOMException('closed', 'AbortError'));
		await expect(uid).rejects.toMatchObject({ name: 'AbortError' });
		expect(reader.signal?.aborted).toBe(true);
	});

	it('tells a refused permission from other failures', async () => {
		FakeReader.scanError = new DOMException('no', 'NotAllowedError');
		await expect(readTagUid(new AbortController().signal)).rejects.toMatchObject({
			failure: 'denied'
		});
		FakeReader.scanError = new DOMException('busy', 'NotReadableError');
		await expect(readTagUid(new AbortController().signal)).rejects.toBeInstanceOf(NfcError);
	});

	it('refuses a browser without Web NFC', async () => {
		vi.stubGlobal('window', {});
		await expect(readTagUid(new AbortController().signal)).rejects.toMatchObject({
			failure: 'unsupported'
		});
	});
});
