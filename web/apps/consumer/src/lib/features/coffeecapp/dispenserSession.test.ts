import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DispenserRejectedError } from './api.ts';
import { BluetoothError } from './bluetooth.ts';
import type { TransactionStatus } from './dispenser.ts';
import { DispenserSession, type DispenserApi } from './dispenserSession.svelte.ts';

vi.mock('#lib/data/query.svelte.ts', () => ({ invalidate: vi.fn() }));

const OFFLINE_QR = JSON.stringify({
	v: 1,
	mid: 'VM-42',
	tid: 'tx-1',
	n: 'U6',
	amt: 50,
	cur: 'EUR',
	ts: 0
});
const POLLING = { intervalMs: 1_000, maxMs: 10_000, maxErrors: 3 };

let api: { [K in keyof DispenserApi]: ReturnType<typeof vi.fn> };
let statuses: (TransactionStatus | Error)[];

beforeEach(() => {
	vi.useFakeTimers();
	statuses = [];
	api = {
		open: vi.fn(async () => 'tx-1'),
		status: vi.fn(async () => {
			const next = statuses.shift() ?? 'open';
			if (next instanceof Error) throw next;
			return next;
		}),
		close: vi.fn(async () => {}),
		recordVend: vi.fn(async () => {}),
		authorize: vi.fn(async () => {}),
		bluetoothSupported: vi.fn(() => true),
		settled: vi.fn(),
		describe: vi.fn(() => 'described')
	};
});

afterEach(() => vi.useRealTimers());

const session = () => new DispenserSession(api as unknown as DispenserApi, POLLING);
const polls = (count: number) => vi.advanceTimersByTimeAsync(count * POLLING.intervalMs);

describe('an online machine', () => {
	it('opens on its sticker and follows the session until it ends', async () => {
		const dispenser = session();
		statuses = ['open', 'completed'];
		await dispenser.submit(' ABC123 ', false);
		expect(api.open).toHaveBeenCalledWith('ABC123');
		expect(dispenser.view).toEqual({ kind: 'online', transactionId: 'tx-1', status: 'open' });

		await polls(2);
		expect(dispenser.view).toMatchObject({ status: 'completed' });
		expect(api.settled).toHaveBeenCalledOnce();
		await polls(3);
		expect(api.status).toHaveBeenCalledTimes(2);
	});

	it('names an unknown or disabled machine', async () => {
		const dispenser = session();
		api.open.mockRejectedValueOnce(new DispenserRejectedError('unknown_machine'));
		await dispenser.submit('ABC', false);
		expect(dispenser.view).toEqual({ kind: 'error', error: 'invalid_qr' });
		api.open.mockRejectedValueOnce(new DispenserRejectedError('disabled'));
		await dispenser.submit('ABC', false);
		expect(dispenser.view).toEqual({ kind: 'error', error: 'rejected' });
	});

	it('gives the session up as lost when its status can’t be read', async () => {
		const dispenser = session();
		statuses = [new Error('offline'), new Error('offline'), new Error('offline')];
		await dispenser.submit('ABC', false);
		await polls(3);
		expect(dispenser.view).toEqual({ kind: 'error', error: 'lost' });
		await polls(3);
		expect(api.status).toHaveBeenCalledTimes(3);
	});

	it('stops following a session that outlives the limit', async () => {
		const dispenser = session();
		await dispenser.submit('ABC', false);
		await vi.advanceTimersByTimeAsync(POLLING.maxMs + 2 * POLLING.intervalMs);
		expect(dispenser.view).toMatchObject({ kind: 'online', status: 'unknown' });
		expect(api.settled).toHaveBeenCalledOnce();
		const reads = api.status.mock.calls.length;
		await polls(3);
		expect(api.status).toHaveBeenCalledTimes(reads);
	});

	it('closes a session ended while it was opening, and one ended while open', async () => {
		const dispenser = session();
		let opened!: (id: string) => void;
		api.open.mockReturnValueOnce(new Promise((resolve) => (opened = resolve)));
		const submitting = dispenser.submit('ABC', false);
		dispenser.end();
		opened('tx-late');
		await submitting;
		expect(api.close).toHaveBeenCalledWith('tx-late');
		expect(dispenser.view).toEqual({ kind: 'entry' });

		await dispenser.submit('ABC', false);
		dispenser.end();
		expect(api.close).toHaveBeenLastCalledWith('tx-1');
		await polls(2);
		expect(api.status).not.toHaveBeenCalled();
	});

	it('sends the student to top up below a cent, before asking any machine', async () => {
		const dispenser = session();
		await dispenser.submit('ABC', true);
		expect(dispenser.view).toEqual({ kind: 'error', error: 'low_balance' });
		expect(api.open).not.toHaveBeenCalled();
	});
});

describe('an offline machine', () => {
	it('waits for the student’s go-ahead, then authorises over Bluetooth', async () => {
		const dispenser = session();
		await dispenser.submit(OFFLINE_QR, false);
		expect(dispenser.view).toMatchObject({ kind: 'offline', phase: null });
		expect(api.authorize).not.toHaveBeenCalled();

		await dispenser.authorizeOffline();
		expect(api.authorize).toHaveBeenCalledOnce();
		expect(api.settled).toHaveBeenCalledOnce();
	});

	it('hides the pay button at once, so a second tap pays nothing', async () => {
		const dispenser = session();
		api.authorize.mockReturnValueOnce(new Promise(() => {}));
		await dispenser.submit(OFFLINE_QR, false);
		void dispenser.authorizeOffline();
		expect(dispenser.view).toMatchObject({ phase: 'searching' });
		expect(dispenser.busy).toBe(true);
		void dispenser.authorizeOffline();
		expect(api.authorize).toHaveBeenCalledOnce();
	});

	it('goes back to the go-ahead when the chooser is dismissed', async () => {
		const dispenser = session();
		api.authorize.mockRejectedValueOnce(new BluetoothError('cancelled'));
		await dispenser.submit(OFFLINE_QR, false);
		await dispenser.authorizeOffline();
		expect(dispenser.view).toMatchObject({ kind: 'offline', phase: null });
	});

	it('warns that a recorded vend may be charged when the machine never heard', async () => {
		const dispenser = session();
		api.authorize.mockRejectedValueOnce(new BluetoothError('unconfirmed'));
		await dispenser.submit(OFFLINE_QR, false);
		await dispenser.authorizeOffline();
		expect(dispenser.view).toEqual({ kind: 'error', error: 'unconfirmed' });
		expect(api.settled).toHaveBeenCalledOnce();
	});

	it('needs Web Bluetooth', async () => {
		const dispenser = session();
		api.bluetoothSupported.mockReturnValue(false);
		await dispenser.submit(OFFLINE_QR, false);
		expect(dispenser.view).toEqual({ kind: 'error', error: 'bluetooth_unsupported' });
	});
});
