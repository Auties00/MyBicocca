import type { OfflineDispenserQr } from './dispenser.ts';

// The offline vending-machine handshake over Web Bluetooth, as the Android app does it: find the
// machine (its Bluetooth name is the QR's machine id), connect, record the vend server-side, then
// write the literal `OK` to the vendor characteristic, or `KO` if recording failed.
//
// Chromium-only: Safari and Firefox have no Web Bluetooth. `requestDevice` needs a user gesture,
// so it must be called straight from a click.

const SERVICE_UUID = 'e92a2ece-1440-4ede-9c6c-68b82ea22a00';
const CHARACTERISTIC_UUID = 'e92a2ece-1440-4ede-9c6c-68b82ea22a01';
/** A write without response has no completion worth waiting for: the link stays up this long. */
const WRITE_SETTLE_MS = 250;
/** A write a machine out of reach leaves hanging is given up, and with it the link: nothing stays blocked. */
const WRITE_LIMIT_MS = 5_000;

/** The slice of Web Bluetooth used here; the DOM typings don't ship it. */
interface BluetoothCharacteristic {
	writeValueWithoutResponse(value: BufferSource): Promise<void>;
}
interface BluetoothServer {
	connected: boolean;
	disconnect(): void;
	getPrimaryService(uuid: string): Promise<{
		getCharacteristic(uuid: string): Promise<BluetoothCharacteristic>;
	}>;
}
interface BluetoothDevice {
	gatt?: { connect(): Promise<BluetoothServer> };
}
interface Bluetooth {
	getAvailability?(): Promise<boolean>;
	requestDevice(options: {
		filters: { services?: string[]; name?: string }[];
		optionalServices?: string[];
	}): Promise<BluetoothDevice>;
}

function bluetooth(): Bluetooth | undefined {
	return typeof navigator === 'undefined'
		? undefined
		: (navigator as Navigator & { bluetooth?: Bluetooth }).bluetooth;
}

export function isBluetoothSupported(): boolean {
	return bluetooth() !== undefined;
}

export type OfflinePhase = 'searching' | 'connecting' | 'recording' | 'authorizing' | 'done';

export type BluetoothFailure =
	'unsupported' | 'off' | 'cancelled' | 'not_found' | 'unconfirmed' | 'failed';

export class BluetoothError extends Error {
	override readonly name = 'BluetoothError';
	constructor(
		readonly failure: BluetoothFailure,
		options?: { cause?: unknown }
	) {
		super(failure, options);
	}
}

/**
 * Authorises `qr`'s machine. `record` runs once the link is up and before the write: when it
 * throws, `KO` is written (best effort) and its error is passed on unchanged. When `OK` can't be
 * written after the vend was recorded, the failure is `unconfirmed`: the student may have been
 * charged without the machine hearing so.
 */
export async function authorizeOfflineVend(
	qr: OfflineDispenserQr,
	record: () => Promise<void>,
	onPhase: (phase: OfflinePhase) => void
): Promise<void> {
	const api = bluetooth();
	if (!api) throw new BluetoothError('unsupported');
	if (api.getAvailability && !(await api.getAvailability())) throw new BluetoothError('off');

	onPhase('searching');
	let device: BluetoothDevice;
	try {
		device = await api.requestDevice({
			filters: [{ services: [SERVICE_UUID], name: qr.machineId }],
			optionalServices: [SERVICE_UUID]
		});
	} catch (error) {
		// The chooser reports a dismissal and "nothing found" alike, as NotFoundError.
		const name = error instanceof DOMException ? error.name : '';
		throw new BluetoothError(name === 'NotFoundError' ? 'cancelled' : 'failed', { cause: error });
	}
	if (!device.gatt) throw new BluetoothError('failed');

	onPhase('connecting');
	let server: BluetoothServer | undefined;
	try {
		let characteristic: BluetoothCharacteristic;
		try {
			server = await device.gatt.connect();
			const service = await server.getPrimaryService(SERVICE_UUID);
			characteristic = await service.getCharacteristic(CHARACTERISTIC_UUID);
		} catch (error) {
			throw new BluetoothError('not_found', { cause: error });
		}
		const write = async (value: 'OK' | 'KO') => {
			await Promise.race([
				characteristic.writeValueWithoutResponse(new TextEncoder().encode(value)),
				new Promise((_, reject) =>
					setTimeout(() => reject(new DOMException(value, 'TimeoutError')), WRITE_LIMIT_MS)
				)
			]);
			await new Promise((resolve) => setTimeout(resolve, WRITE_SETTLE_MS));
		};

		onPhase('recording');
		try {
			await record();
		} catch (error) {
			await write('KO').catch(() => {});
			throw error;
		}
		onPhase('authorizing');
		try {
			await write('OK');
		} catch (error) {
			throw new BluetoothError('unconfirmed', { cause: error });
		}
		onPhase('done');
	} finally {
		if (server?.connected) server.disconnect();
	}
}
