import { normalizeTagUid } from './model.ts';

// Reads a CoffeecApp key fob with Web NFC (Chrome on Android only). The fob's UID comes as the
// reading's serial number; its NDEF URL record (the tag URL) is the fallback when the browser
// hides the serial.

interface NdefRecord {
	recordType: string;
	data?: DataView;
}
interface NdefReadingEvent extends Event {
	serialNumber?: string;
	message?: { records: NdefRecord[] };
}
interface NdefReader extends EventTarget {
	scan(options?: { signal?: AbortSignal }): Promise<void>;
}

export function isNfcSupported(): boolean {
	return typeof window !== 'undefined' && 'NDEFReader' in window;
}

export type NfcFailure = 'unsupported' | 'denied' | 'failed';

export class NfcError extends Error {
	override readonly name = 'NfcError';
	constructor(
		readonly failure: NfcFailure,
		options?: { cause?: unknown }
	) {
		super(failure, options);
	}
}

function uidFromReading(event: NdefReadingEvent): string | null {
	const fromSerial = event.serialNumber ? normalizeTagUid(event.serialNumber) : null;
	if (fromSerial) return fromSerial;
	for (const record of event.message?.records ?? []) {
		if (record.recordType !== 'url' || !record.data) continue;
		const uid = normalizeTagUid(new TextDecoder().decode(record.data));
		if (uid) return uid;
	}
	return null;
}

/**
 * Listens for a fob until one is read or `signal` aborts; resolves with its UID as hex, and stops
 * listening either way. Must be started from a click, the first time, for the browser to ask for
 * permission.
 */
export async function readTagUid(signal: AbortSignal): Promise<string> {
	const Reader = (window as Window & { NDEFReader?: new () => NdefReader }).NDEFReader;
	if (!Reader) throw new NfcError('unsupported');
	// The scan's own signal: aborted once a tag is read, so the reader lets go of the NFC radio.
	const scan = new AbortController();
	const stop = () => scan.abort(signal.reason);
	signal.addEventListener('abort', stop, { once: true });
	const reader = new Reader();
	try {
		await reader.scan({ signal: scan.signal });
		return await new Promise<string>((resolve, reject) => {
			scan.signal.addEventListener(
				'abort',
				() => reject(signal.reason ?? new DOMException('Aborted', 'AbortError')),
				{ once: true }
			);
			reader.addEventListener(
				'reading',
				(event) => {
					const uid = uidFromReading(event as NdefReadingEvent);
					if (uid) resolve(uid);
				},
				{ signal: scan.signal }
			);
		});
	} catch (error) {
		if (signal.aborted) throw error;
		const name = error instanceof DOMException ? error.name : '';
		throw new NfcError(name === 'NotAllowedError' ? 'denied' : 'failed', { cause: error });
	} finally {
		signal.removeEventListener('abort', stop);
		scan.abort();
	}
}
