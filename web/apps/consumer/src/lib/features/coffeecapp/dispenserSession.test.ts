import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoffeecAppError } from '@mybicocca/data-api/coffeecapp';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import { NetworkError, RelayError } from '#lib/api/errors.ts';
import { accountStore } from '#lib/data/accountStore.ts';
import { invalidate } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { m } from '#lib/paraglide/messages.js';
import { toast } from '#lib/ui/toast.svelte.ts';
import { DispenserRejectedError, PaymentUnclearError } from './api.ts';
import { BluetoothError } from './bluetooth.ts';
import type { TransactionStatus } from './dispenser.ts';
import {
	DispenserSession,
	dispenserSession,
	type DispenserApi
} from './dispenserSession.svelte.ts';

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
		describe: vi.fn(() => 'described'),
		tell: vi.fn()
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

	it('may have opened a machine whose answer was lost', async () => {
		const dispenser = session();
		api.open.mockRejectedValueOnce(new PaymentUnclearError());
		await dispenser.submit('ABC', false);
		expect(dispenser.view).toEqual({ kind: 'error', error: 'lost' });
		expect(api.settled).toHaveBeenCalledOnce();
	});

	it('left while a machine opens, and its answer lost: told that it may be open', async () => {
		const dispenser = session();
		let lose!: (error: Error) => void;
		api.open.mockReturnValueOnce(new Promise((_resolve, reject) => (lose = reject)));
		const opened = dispenser.submit('ABC', false);
		dispenser.end();
		lose(new PaymentUnclearError());
		await opened;
		expect(api.tell).toHaveBeenCalledWith({ kind: 'error', error: 'lost' });
		expect(dispenser.view).toEqual({ kind: 'entry' });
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

describe('an offline machine whose payment gets no clear answer', () => {
	let written: string[];
	let disconnect: ReturnType<typeof vi.fn>;
	let record: ReturnType<typeof vi.fn>;
	let dispenser: DispenserSession;
	let scope: SessionScope;
	let accounts = 0;

	beforeEach(async () => {
		vi.mocked(invalidate).mockClear();
		written = [];
		disconnect = vi.fn();
		record = vi.fn();
		const writeValueWithoutResponse = async (value: Uint8Array) => {
			written.push(new TextDecoder().decode(value));
		};
		const server = {
			connected: true,
			disconnect,
			getPrimaryService: async () => ({
				getCharacteristic: async () => ({ writeValueWithoutResponse })
			})
		};
		vi.stubGlobal('navigator', {
			onLine: true,
			bluetooth: { requestDevice: async () => ({ gatt: { connect: async () => server } }) }
		});
		vi.spyOn(accountStore, 'secrets').mockResolvedValue({
			password: 'p',
			wsToken: 'made-up',
			privateToken: 'made-up',
			coffeecApp: { uid: 'u1', accessToken: 'token', refreshToken: 'refresh' }
		});
		toast.items = [];
		scope = {
			account: { id: `acct-${++accounts}` },
			api: { coffeecApp: { dispensers: { recordOfflineTransaction: record } } }
		} as unknown as SessionScope;
		dispenser = dispenserSession(scope);
		await dispenser.submit(OFFLINE_QR, false);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	async function pay() {
		const paid = dispenser.authorizeOffline();
		await vi.runAllTimersAsync();
		await paid;
	}

	const failure = (status: number) =>
		new CoffeecAppError(new ApiFailure(status, undefined, `HTTP ${status}`));

	it.each([
		['a lost answer', new NetworkError('gone')],
		['a relay that got none', new RelayError('upstream_unreachable', 502, 'gone')],
		['a timeout', new DOMException('', 'TimeoutError')],
		['a 500', failure(500)],
		['a 503', failure(503)],
		['a 408', failure(408)]
	])(
		'%s: the machine is told not to pour, once, and the balance is read again',
		async (_, error) => {
			record.mockRejectedValue(error);
			await pay();
			expect(dispenser.view).toEqual({ kind: 'error', error: 'unclear' });
			expect(dispenser.busy).toBe(false);
			expect(record).toHaveBeenCalledOnce();
			expect(written).toEqual(['KO']);
			expect(disconnect).toHaveBeenCalledOnce();
			expect(invalidate).toHaveBeenCalledOnce();
		}
	);

	/** Sends the payment and leaves its answer to the test. */
	async function sent() {
		let fail!: (error: Error) => void;
		let done!: () => void;
		record.mockReturnValue(
			new Promise<void>((resolve, reject) => {
				fail = reject;
				done = resolve;
			})
		);
		const paid = dispenser.authorizeOffline();
		await vi.advanceTimersByTimeAsync(0);
		expect(record).toHaveBeenCalledOnce();
		const over = async () => {
			await vi.runAllTimersAsync();
			await paid;
		};
		return { fail: (error: Error) => (fail(error), over()), done: () => (done(), over()) };
	}

	it('left while the payment is out: its unclear end is told, and the balance read again', async () => {
		const { fail } = await sent();
		dispenser.end();
		await fail(new NetworkError('gone'));
		expect(toast.items).toMatchObject([
			{
				message: m.coffeecapp_dispenser_unclear_title(),
				description: m.coffeecapp_dispenser_unclear(),
				duration: 0,
				afterLock: 'same-account'
			}
		]);
		expect(dispenser.view).toEqual({ kind: 'entry' });
		expect(record).toHaveBeenCalledOnce();
		expect(written).toEqual(['KO']);
		expect(disconnect).toHaveBeenCalledOnce();
		expect(invalidate).toHaveBeenCalledOnce();
	});

	it('opened again while the payment is out: the same one, and no second is sent', async () => {
		const { fail } = await sent();
		dispenser.end();
		const again = dispenserSession(scope);
		expect(again).toBe(dispenser);
		expect(again.resume()).toBe(true);
		expect(again.view).toMatchObject({ kind: 'offline', phase: 'recording' });
		await again.submit(OFFLINE_QR, false);
		await again.authorizeOffline();
		expect(record).toHaveBeenCalledOnce();
		await fail(new NetworkError('gone'));
		expect(again.view).toEqual({ kind: 'error', error: 'unclear' });
		expect(toast.items).toEqual([]);
		expect(dispenserSession(scope)).not.toBe(dispenser);
	});

	it('left while the payment is out, and paid: the machine pours', async () => {
		const { done } = await sent();
		dispenser.end();
		await done();
		expect(written).toEqual(['OK']);
		expect(dispenser.view).toEqual({ kind: 'entry' });
		expect(invalidate).toHaveBeenCalledOnce();
	});

	it('one left before it was sent ends late: the next stays the only one out', async () => {
		let choose!: () => void;
		const chosen = new Promise<void>((resolve) => (choose = resolve));
		const { bluetooth } = navigator as unknown as {
			bluetooth: { requestDevice: () => Promise<unknown> };
		};
		vi.spyOn(bluetooth, 'requestDevice').mockImplementationOnce(async () => {
			await chosen;
			throw new DOMException('', 'NotFoundError');
		});
		const first = dispenser.authorizeOffline();
		dispenser.end();
		await dispenser.submit(OFFLINE_QR, false);
		const { fail } = await sent();
		choose();
		await first;
		expect(dispenser.out).toBe(true);
		await fail(new NetworkError('gone'));
		expect(record).toHaveBeenCalledOnce();
		expect(dispenser.view).toEqual({ kind: 'error', error: 'unclear' });
	});

	it('left before the payment was sent: it is not', async () => {
		const paid = dispenser.authorizeOffline();
		dispenser.end();
		await vi.runAllTimersAsync();
		await paid;
		expect(record).not.toHaveBeenCalled();
		expect(written).toEqual(['KO']);
		expect(toast.items).toEqual([]);
		expect(dispenser.view).toEqual({ kind: 'entry' });
	});

	it('a clear refusal stays one', async () => {
		record.mockRejectedValue(failure(402));
		await pay();
		expect(dispenser.view).toEqual({
			kind: 'error',
			error: 'offline_failed',
			detail: expect.any(String)
		});
		expect(written).toEqual(['KO']);
		expect(invalidate).not.toHaveBeenCalled();
	});
});
