import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BluetoothError, authorizeOfflineVend, type OfflinePhase } from './bluetooth.ts';
import type { OfflineDispenserQr } from './dispenser.ts';

const qr: OfflineDispenserQr = {
	version: 1,
	machineId: 'VM-42',
	transactionId: 'tx-1',
	machineName: 'U6',
	amountMilliEuros: 500,
	currency: 'EUR',
	timestamp: 0
};

let written: string[];
let write: ReturnType<typeof vi.fn>;
let server: {
	connected: boolean;
	disconnect: ReturnType<typeof vi.fn>;
	getPrimaryService: ReturnType<typeof vi.fn>;
};
let requestDevice: ReturnType<typeof vi.fn>;

beforeEach(() => {
	vi.useFakeTimers();
	written = [];
	write = vi.fn(async (value: Uint8Array) => {
		written.push(new TextDecoder().decode(value));
	});
	server = {
		connected: true,
		disconnect: vi.fn(),
		getPrimaryService: vi.fn(async () => ({
			getCharacteristic: async () => ({ writeValueWithoutResponse: write })
		}))
	};
	requestDevice = vi.fn(async () => ({ gatt: { connect: async () => server } }));
	vi.stubGlobal('navigator', { bluetooth: { requestDevice } });
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

/** Runs the handshake to its end, letting the post-write settle delays pass. */
async function authorize(record: () => Promise<void>) {
	const phases: OfflinePhase[] = [];
	const result = authorizeOfflineVend(qr, record, (phase) => phases.push(phase)).then(
		() => undefined,
		(error: unknown) => error
	);
	await vi.runAllTimersAsync();
	return { error: await result, phases };
}

describe('authorizeOfflineVend', () => {
	it('records the vend before telling the machine OK, then lets go of it', async () => {
		const record = vi.fn(async () => {
			expect(written).toEqual([]);
		});
		const { error, phases } = await authorize(record);
		expect(error).toBeUndefined();
		expect(requestDevice).toHaveBeenCalledWith(
			expect.objectContaining({ filters: [expect.objectContaining({ name: 'VM-42' })] })
		);
		expect(record).toHaveBeenCalledOnce();
		expect(written).toEqual(['OK']);
		expect(phases).toEqual(['searching', 'connecting', 'recording', 'authorizing', 'done']);
		expect(server.disconnect).toHaveBeenCalledOnce();
	});

	it('tells the machine KO and passes the failure on when recording fails', async () => {
		const refused = new Error('refused');
		const { error } = await authorize(async () => {
			throw refused;
		});
		expect(error).toBe(refused);
		expect(written).toEqual(['KO']);
		expect(server.disconnect).toHaveBeenCalledOnce();
	});

	it('passes a recording failure on as it is, even a DOMException', async () => {
		const aborted = new DOMException('aborted', 'AbortError');
		const { error } = await authorize(async () => {
			throw aborted;
		});
		expect(error).toBe(aborted);
	});

	it('says the vend is unconfirmed, without a KO, when OK can’t be written', async () => {
		write.mockRejectedValueOnce(new DOMException('gone', 'NetworkError'));
		const { error } = await authorize(async () => {});
		expect(error).toBeInstanceOf(BluetoothError);
		expect((error as BluetoothError).failure).toBe('unconfirmed');
		expect(write).toHaveBeenCalledOnce();
	});

	it('gives up a write that hangs, and lets go of the machine', async () => {
		write.mockImplementation(() => new Promise(() => {}));
		const unsure = new Error('no answer');
		const { error } = await authorize(async () => {
			throw unsure;
		});
		expect(error).toBe(unsure);
		expect(server.disconnect).toHaveBeenCalledOnce();

		const { error: unheard } = await authorize(async () => {});
		expect((unheard as BluetoothError).failure).toBe('unconfirmed');
		expect(server.disconnect).toHaveBeenCalledTimes(2);
	});

	it('tells a dismissed chooser from a machine that never answered', async () => {
		requestDevice.mockRejectedValueOnce(new DOMException('cancelled', 'NotFoundError'));
		expect(((await authorize(async () => {})).error as BluetoothError).failure).toBe('cancelled');

		server.getPrimaryService.mockRejectedValueOnce(new DOMException('no service', 'NotFoundError'));
		const record = vi.fn(async () => {});
		const { error } = await authorize(record);
		expect((error as BluetoothError).failure).toBe('not_found');
		expect(record).not.toHaveBeenCalled();
	});

	it('refuses a browser without Bluetooth, and Bluetooth turned off', async () => {
		vi.stubGlobal('navigator', {});
		expect(((await authorize(async () => {})).error as BluetoothError).failure).toBe('unsupported');

		vi.stubGlobal('navigator', {
			bluetooth: { requestDevice, getAvailability: async () => false }
		});
		expect(((await authorize(async () => {})).error as BluetoothError).failure).toBe('off');
		expect(requestDevice).not.toHaveBeenCalled();
	});
});
