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
/** Settles once no press is under way: at once, unless a test holds one. */
const pressOver = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('#lib/ui/steady.svelte.ts', async (original) => ({
	...(await original<typeof import('#lib/ui/steady.svelte.ts')>()),
	pressOver
}));
/** The vault in memory, over a reload too; not encrypted, which the tests' clock would run ahead of. */
const kept = vi.hoisted(() => new Map<string, unknown>());
vi.mock('#lib/data/vault.ts', () => ({
	vault: {
		get: async (key: string) => kept.get(key),
		set: async (key: string, value: unknown) => void kept.set(key, value),
		delete: async (key: string) => void kept.delete(key)
	}
}));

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
		tell: vi.fn(),
		unanswered: vi.fn(async () => []),
		keep: vi.fn((what) => ({ what, at: 1, until: 2 })),
		settle: vi.fn(),
		opened: vi.fn(async () => undefined),
		over: vi.fn()
	};
});

afterEach(() => vi.useRealTimers());

const session = () => new DispenserSession(api as unknown as DispenserApi, POLLING);
const polls = (count: number) => vi.advanceTimersByTimeAsync(count * POLLING.intervalMs);

describe('with a press under way', () => {
	let lift: () => void;
	beforeEach(() => {
		pressOver.mockClear();
		pressOver.mockReturnValueOnce(new Promise<void>((resolve) => (lift = resolve)));
		api.unanswered.mockResolvedValue([{ what: { amount: 50 }, at: 1, until: 2 }]);
	});
	afterEach(() => void pressOver.mockReset().mockImplementation(() => Promise.resolve()));

	it('one never answered takes the place of the code only once that is over', async () => {
		const dispenser = session();
		const recalled = dispenser.recall('u1');
		await vi.advanceTimersByTimeAsync(20);
		expect([pressOver.mock.calls.length, dispenser.view.kind]).toEqual([1, 'entry']);
		lift();
		expect(await recalled).toBe(true);
		expect(dispenser.view.kind).toBe('error');
	});

	it('a machine still open is shown at once: that press opens no second', async () => {
		const dispenser = session();
		api.opened.mockResolvedValue({ transactionId: 'tx-1', at: 0 });
		void dispenser.recall('u1');
		await vi.advanceTimersByTimeAsync(20);
		expect(dispenser.view.kind).toBe('online');
		dispenser.end();
	});
});

describe('an online machine', () => {
	it('opens on its sticker and follows the session until it ends', async () => {
		const dispenser = session();
		statuses = ['open', 'completed'];
		await dispenser.submit(' ABC123 ', false, 'u1');
		expect(api.open).toHaveBeenCalledWith('ABC123', 'u1', [], expect.any(Function));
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
		await dispenser.submit('ABC', false, 'u1');
		expect(dispenser.view).toEqual({ kind: 'error', error: 'invalid_qr' });
		api.open.mockRejectedValueOnce(new DispenserRejectedError('disabled'));
		await dispenser.submit('ABC', false, 'u1');
		expect(dispenser.view).toEqual({ kind: 'error', error: 'rejected' });
	});

	it('gives the session up as lost when its status can’t be read', async () => {
		const dispenser = session();
		statuses = [new Error('offline'), new Error('offline'), new Error('offline')];
		await dispenser.submit('ABC', false, 'u1');
		await polls(3);
		expect(dispenser.view).toEqual({ kind: 'error', error: 'lost' });
		await polls(3);
		expect(api.status).toHaveBeenCalledTimes(3);
		// Told of after a reload too, until the student goes on.
		expect(api.keep.mock.calls).toEqual([[{ amount: null }]]);
		expect(api.settle).not.toHaveBeenCalled();
		dispenser.goOn();
		await polls(1);
		expect(api.settle.mock.calls).toEqual([[{ what: { amount: null }, at: 1, until: 2 }]]);
	});

	it('stops following a session that outlives the limit', async () => {
		const dispenser = session();
		await dispenser.submit('ABC', false, 'u1');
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
		const submitting = dispenser.submit('ABC', false, 'u1');
		await vi.waitFor(() => expect(api.open).toHaveBeenCalledOnce());
		dispenser.end();
		opened('tx-late');
		await submitting;
		expect(api.close).toHaveBeenCalledWith('tx-late');
		expect(dispenser.view).toEqual({ kind: 'entry' });

		await dispenser.submit('ABC', false, 'u1');
		dispenser.end();
		expect(api.close).toHaveBeenLastCalledWith('tx-1');
		await polls(2);
		expect(api.status).not.toHaveBeenCalled();
	});

	it('may have opened a machine whose answer was lost', async () => {
		const dispenser = session();
		api.open.mockRejectedValueOnce(new PaymentUnclearError());
		await dispenser.submit('ABC', false, 'u1');
		expect(dispenser.view).toEqual({ kind: 'error', error: 'lost' });
		expect(api.settled).toHaveBeenCalledOnce();
	});

	it('left while a machine opens, and its answer lost: told that it may be open', async () => {
		const dispenser = session();
		let lose!: (error: Error) => void;
		api.open.mockReturnValueOnce(new Promise((_resolve, reject) => (lose = reject)));
		const opened = dispenser.submit('ABC', false, 'u1');
		await vi.waitFor(() => expect(api.open).toHaveBeenCalledOnce());
		dispenser.end();
		lose(new PaymentUnclearError());
		await opened;
		expect(api.tell).toHaveBeenCalledWith({ kind: 'error', error: 'lost' });
		expect(dispenser.view).toEqual({ kind: 'entry' });
	});

	it('sends the student to top up below a cent, before asking any machine', async () => {
		const dispenser = session();
		await dispenser.submit('ABC', true, 'u1');
		expect(dispenser.view).toEqual({ kind: 'error', error: 'low_balance' });
		expect(api.open).not.toHaveBeenCalled();
	});
});

describe('an offline machine', () => {
	it('waits for the student’s go-ahead, then authorises over Bluetooth', async () => {
		const dispenser = session();
		await dispenser.submit(OFFLINE_QR, false, 'u1');
		expect(dispenser.view).toMatchObject({ kind: 'offline', phase: null });
		expect(api.authorize).not.toHaveBeenCalled();

		await dispenser.authorizeOffline('u1');
		expect(api.authorize).toHaveBeenCalledOnce();
		expect(api.settled).toHaveBeenCalledOnce();
	});

	it('hides the pay button at once, so a second tap pays nothing', async () => {
		const dispenser = session();
		api.authorize.mockReturnValueOnce(new Promise(() => {}));
		await dispenser.submit(OFFLINE_QR, false, 'u1');
		void dispenser.authorizeOffline('u1');
		expect(dispenser.view).toMatchObject({ phase: 'searching' });
		expect(dispenser.busy).toBe(true);
		void dispenser.authorizeOffline('u1');
		expect(api.authorize).toHaveBeenCalledOnce();
	});

	it('goes back to the go-ahead when the chooser is dismissed', async () => {
		const dispenser = session();
		api.authorize.mockRejectedValueOnce(new BluetoothError('cancelled'));
		await dispenser.submit(OFFLINE_QR, false, 'u1');
		await dispenser.authorizeOffline('u1');
		expect(dispenser.view).toMatchObject({ kind: 'offline', phase: null });
	});

	it('warns that a recorded vend may be charged when the machine never heard', async () => {
		const dispenser = session();
		api.authorize.mockRejectedValueOnce(new BluetoothError('unconfirmed'));
		await dispenser.submit(OFFLINE_QR, false, 'u1');
		await dispenser.authorizeOffline('u1');
		expect(dispenser.view).toEqual({ kind: 'error', error: 'unconfirmed' });
		expect(api.settled).toHaveBeenCalledOnce();
	});

	it('needs Web Bluetooth', async () => {
		const dispenser = session();
		api.bluetoothSupported.mockReturnValue(false);
		await dispenser.submit(OFFLINE_QR, false, 'u1');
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
		await dispenser.submit(OFFLINE_QR, false, 'u1');
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	async function pay() {
		const paid = dispenser.authorizeOffline('u1');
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
		const paid = dispenser.authorizeOffline('u1');
		await vi.waitFor(() => expect(record).toHaveBeenCalledOnce());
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
				afterLock: 'same-account',
				first: true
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
		await again.submit(OFFLINE_QR, false, 'u1');
		await again.authorizeOffline('u1');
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
		const first = dispenser.authorizeOffline('u1');
		dispenser.end();
		await dispenser.submit(OFFLINE_QR, false, 'u1');
		const { fail } = await sent();
		choose();
		await first;
		expect(dispenser.out).toBe(true);
		await fail(new NetworkError('gone'));
		expect(record).toHaveBeenCalledOnce();
		expect(dispenser.view).toEqual({ kind: 'error', error: 'unclear' });
	});

	it('left before the payment was sent: it is not', async () => {
		const paid = dispenser.authorizeOffline('u1');
		dispenser.end();
		await vi.runAllTimersAsync();
		await paid;
		expect(record).not.toHaveBeenCalled();
		expect(written).toEqual(['KO']);
		expect(toast.items).toEqual([]);
		expect(dispenser.view).toEqual({ kind: 'entry' });
	});

	/** The page loaded anew: nothing of this tab is left but what is kept. */
	async function reloaded(): Promise<DispenserSession> {
		vi.resetModules();
		const { accountStore: store } = await import('#lib/data/accountStore.ts');
		vi.spyOn(store, 'secrets').mockImplementation(accountStore.secrets);
		const { dispenserSession: anew } = await import('./dispenserSession.svelte.ts');
		return anew(scope) as DispenserSession;
	}

	it('never answered, and the page loaded anew: said before another is paid', async () => {
		record.mockRejectedValue(new NetworkError('gone'));
		await pay();
		const next = await reloaded();
		expect(await next.recall('u1')).toBe(true);
		expect(next.view).toEqual({ kind: 'error', error: 'unclear' });
		next.goOn();
		expect(next.view).toEqual({ kind: 'entry' });
		await vi.runAllTimersAsync();
		expect(await next.recall('u1')).toBe(false);
	});

	it('never answered, and the dialog closed before it could say so: the next one does', async () => {
		record.mockRejectedValue(new NetworkError('gone'));
		await pay();
		const next = await reloaded();
		expect(await next.recall('u1', () => false)).toBe(false);
		next.goOn();
		await vi.runAllTimersAsync();
		expect(await next.recall('u1')).toBe(true);
	});

	it('recorded, and the machine not told: said after a reload too, and nothing paid before', async () => {
		let pours = false;
		const { bluetooth } = navigator as unknown as {
			bluetooth: { requestDevice: () => Promise<unknown> };
		};
		const writeValueWithoutResponse = async () => {
			if (!pours) throw new Error('out of reach');
		};
		const server = {
			connected: true,
			disconnect,
			getPrimaryService: async () => ({
				getCharacteristic: async () => ({ writeValueWithoutResponse })
			})
		};
		vi.spyOn(bluetooth, 'requestDevice').mockResolvedValue({
			gatt: { connect: async () => server }
		});
		record.mockResolvedValue(undefined);
		await pay();
		expect(dispenser.view).toEqual({ kind: 'error', error: 'unconfirmed' });

		const unaware = await reloaded();
		await unaware.submit(OFFLINE_QR, false, 'u1');
		const paid = unaware.authorizeOffline('u1');
		await vi.runAllTimersAsync();
		await paid;
		expect(record).toHaveBeenCalledOnce();

		const next = await reloaded();
		expect(await next.recall('u1')).toBe(true);
		expect(next.view).toEqual({ kind: 'error', error: 'unconfirmed' });
		next.goOn();
		await vi.runAllTimersAsync();
		pours = true;
		await next.submit(OFFLINE_QR, false, 'u1');
		const again = next.authorizeOffline('u1');
		await vi.runAllTimersAsync();
		await again;
		expect(record).toHaveBeenCalledTimes(2);
	});

	it('never answered, and paid from a page that was not told: not sent', async () => {
		record.mockRejectedValue(new NetworkError('gone'));
		await pay();
		const next = await reloaded();
		await next.submit(OFFLINE_QR, false, 'u1');
		const paid = next.authorizeOffline('u1');
		await vi.runAllTimersAsync();
		await paid;
		expect(record).toHaveBeenCalledOnce();
		expect(written).toEqual(['KO', 'KO']);
		expect(next.view).toEqual({ kind: 'error', error: 'unclear' });
	});

	it('sent again by a student who was told', async () => {
		record.mockRejectedValueOnce(new NetworkError('gone')).mockResolvedValueOnce(undefined);
		await pay();
		dispenser.goOn();
		await dispenser.submit(OFFLINE_QR, false, 'u1');
		await pay();
		expect(record).toHaveBeenCalledTimes(2);
		expect(written).toEqual(['KO', 'OK']);
	});

	it.each([
		['late: sent all the same', 1_500, true],
		['too late: sent without, for what was sent before to be looked up', 60_000, false]
	])('storage says which the student was told of %s', async (_, ms, known) => {
		const mark = { what: { amount: 500 }, at: 1, until: 2 };
		api.recordVend.mockRejectedValueOnce(new PaymentUnclearError());
		api.authorize.mockImplementation(async (_qr, recordVend) => recordVend());
		api.unanswered.mockImplementation(
			() => new Promise((resolve) => setTimeout(() => resolve([mark]), ms))
		);
		const machine = session();
		await machine.submit(OFFLINE_QR, false, 'u1');
		await machine.authorizeOffline('u1');
		expect(machine.view).toEqual({ kind: 'error', error: 'unclear' });
		machine.goOn();
		await machine.submit(OFFLINE_QR, false, 'u1');
		const paid = machine.authorizeOffline('u1');
		await vi.advanceTimersByTimeAsync(2_500);
		await paid;
		expect(api.recordVend).toHaveBeenLastCalledWith(expect.anything(), 'u1', known ? [mark] : []);
	});

	it('another CoffeecApp account linked just before it is sent: that one never pays', async () => {
		vi.mocked(accountStore.secrets).mockResolvedValue({
			password: 'p',
			wsToken: 'made-up',
			privateToken: 'made-up',
			coffeecApp: { uid: 'u2', accessToken: 'other', refreshToken: 'refresh' }
		});
		await pay();
		expect(record).not.toHaveBeenCalled();
		expect(written).toEqual(['KO']);
		expect(dispenser.view).toMatchObject({ kind: 'error', error: 'offline_failed' });
		expect(await (await reloaded()).recall('u1')).toBe(false);
	});

	describe('an online machine whose opening had no answer', () => {
		let openTransaction: ReturnType<typeof vi.fn>;
		let getTransactionStatus: ReturnType<typeof vi.fn>;
		let closeTransaction: ReturnType<typeof vi.fn>;

		beforeEach(async () => {
			getTransactionStatus = vi.fn().mockResolvedValue({ status: 'open' });
			closeTransaction = vi.fn().mockResolvedValue(undefined);
			openTransaction = vi.fn().mockRejectedValueOnce(new NetworkError('gone'));
			openTransaction.mockResolvedValue({ transactionId: 'tx-2' });
			Object.assign(scope.api.coffeecApp.dispensers, {
				getStickerInfo: async () => ({ exists: true, disabled: false }),
				openTransaction,
				getTransactionStatus,
				closeTransaction
			});
			dispenser.end();
			await open(dispenser);
		});

		async function open(machine: DispenserSession) {
			const opened = machine.submit('ABC', false, 'u1');
			// Not all timers: an open machine is asked for its status on and on.
			await vi.advanceTimersByTimeAsync(100);
			await opened;
		}

		it('told after a reload, and once', async () => {
			expect(dispenser.view).toEqual({ kind: 'error', error: 'lost' });
			const next = await reloaded();
			expect(await next.recall('u1')).toBe(true);
			expect(next.view).toEqual({ kind: 'error', error: 'lost' });
			next.goOn();
			await vi.advanceTimersByTimeAsync(100);
			expect(await (await reloaded()).recall('u1')).toBe(false);
		});

		it('a page that was not told opens no other, nor pays an offline one', async () => {
			const next = await reloaded();
			await open(next);
			expect(openTransaction).toHaveBeenCalledOnce();
			expect(next.view).toEqual({ kind: 'error', error: 'lost' });

			const last = await reloaded();
			await last.submit(OFFLINE_QR, false, 'u1');
			const paid = last.authorizeOffline('u1');
			await vi.runAllTimersAsync();
			await paid;
			expect(record).not.toHaveBeenCalled();
			expect(written).toEqual(['KO']);
			expect(last.view).toEqual({ kind: 'error', error: 'lost' });
		});

		it('a student who was told opens another, and only that one is left to tell of', async () => {
			dispenser.goOn();
			await open(dispenser);
			expect(dispenser.view).toMatchObject({ kind: 'online', transactionId: 'tx-2' });
			getTransactionStatus.mockResolvedValue({ status: 'completed' });
			const next = await reloaded();
			expect(await next.recall('u1')).toBe(true);
			await vi.advanceTimersByTimeAsync(100);
			expect(next.view).toMatchObject({ transactionId: 'tx-2', status: 'completed' });
			expect(await (await reloaded()).recall('u1')).toBe(false);
		});

		describe('and one that is open as the page is loaded anew', () => {
			beforeEach(async () => {
				dispenser.goOn();
				await open(dispenser);
			});

			it('is back at once, asked how it stands, and followed to its end', async () => {
				const next = await reloaded();
				expect(await next.reopen('u1')).toBe(true);
				await vi.advanceTimersByTimeAsync(100);
				expect(next.view).toEqual({ kind: 'online', transactionId: 'tx-2', status: 'open' });
				expect(getTransactionStatus).toHaveBeenCalledOnce();
				getTransactionStatus.mockResolvedValue({ status: 'completed' });
				await vi.advanceTimersByTimeAsync(3_000);
				expect(next.view).toMatchObject({ status: 'completed' });
				expect(await (await reloaded()).reopen('u1')).toBe(false);
			});

			it('is back before storage says what was never answered', async () => {
				const next = await reloaded();
				const { vends } = await import('./payments.ts');
				vi.spyOn(vends, 'unansweredSoFar').mockReturnValue(new Promise(() => undefined));
				let back: boolean | undefined;
				void next.reopen('u1').then((reopened) => (back = reopened));
				await vi.advanceTimersByTimeAsync(100);
				expect(back).toBe(true);
			});

			it('is not another CoffeecApp account’s', async () => {
				expect(await (await reloaded()).reopen('u2')).toBe(false);
				expect(await (await reloaded()).recall('u2')).toBe(false);
			});

			it('comes back by itself only as long as a machine stays open, and is told of later all the same', async () => {
				await vi.advanceTimersByTimeAsync(11 * 60_000);
				// Followed on this page, it was given up; one whose page was gone was not.
				const at = Date.now() - 11 * 60_000;
				kept.set(`acct/${scope.account.id}/coffeecapp-open`, {
					uid: 'u1',
					transactionId: 'tx-2',
					at
				});
				const next = await reloaded();
				expect(await next.reopen('u1')).toBe(false);
				expect(await next.recall('u1')).toBe(true);
				await vi.advanceTimersByTimeAsync(3_100);
				expect(next.view).toMatchObject({ kind: 'online', status: 'unknown' });
				expect(await (await reloaded()).recall('u1')).toBe(false);
			});

			it('stays to be told of when it could not be closed', async () => {
				closeTransaction.mockRejectedValueOnce(new NetworkError('gone'));
				dispenser.end();
				await vi.advanceTimersByTimeAsync(100);
				expect(await dispenser.recall('u1')).toBe(true);
				dispenser.end();
				await vi.advanceTimersByTimeAsync(100);
				expect(await dispenser.recall('u1')).toBe(false);
			});

			it('says nothing more of its opening, whose answer had only just come', async () => {
				kept.set(`acct/${scope.account.id}/sent/coffeecapp-machine`, {
					open: [{ what: { amount: null }, at: Date.now() - 200, until: Date.now() + 60_000 }]
				});
				const next = await reloaded();
				expect(await next.reopen('u1')).toBe(true);
				getTransactionStatus.mockResolvedValue({ status: 'completed' });
				await vi.advanceTimersByTimeAsync(3_100);
				next.goOn();
				expect(await next.recall('u1')).toBe(false);
			});
		});

		it('with a payment never answered too: the payment is told of', async () => {
			dispenser.goOn();
			record.mockRejectedValue(new NetworkError('gone'));
			await dispenser.submit(OFFLINE_QR, false, 'u1');
			await pay();
			const next = await reloaded();
			await open(next);
			expect(openTransaction).toHaveBeenCalledOnce();
			expect(next.view).toEqual({ kind: 'error', error: 'unclear' });
		});
	});

	it.each([
		['paid offline', () => dispenser.authorizeOffline('u1')],
		['opened', () => dispenser.submit('ABC', false, 'u1')]
	])('%s after the clock was set back: told once, then it goes out', async (_, go) => {
		record.mockRejectedValueOnce(new NetworkError('gone')).mockResolvedValue(undefined);
		const openTransaction = vi.fn().mockResolvedValue({ transactionId: 'tx-2' });
		Object.assign(scope.api.coffeecApp.dispensers, {
			getStickerInfo: async () => ({ exists: true, disabled: false }),
			openTransaction
		});
		await pay();
		vi.setSystemTime(Date.now() - 60 * 60_000);
		dispenser = await reloaded();
		const again = async () => {
			await dispenser.submit(OFFLINE_QR, false, 'u1');
			const gone = go();
			await vi.advanceTimersByTimeAsync(2_500);
			await gone;
		};
		await again();
		expect(dispenser.view).toEqual({ kind: 'error', error: 'unclear' });
		expect(record.mock.calls.length + openTransaction.mock.calls.length).toBe(1);
		dispenser.goOn();
		await again();
		expect(record.mock.calls.length + openTransaction.mock.calls.length).toBe(2);
		dispenser.end();
	});

	it('left before an online machine was opened: it is not, and nothing is left to tell', async () => {
		let known!: (info: unknown) => void;
		const openTransaction = vi.fn();
		const getStickerInfo = vi.fn(() => new Promise((resolve) => (known = resolve)));
		Object.assign(scope.api.coffeecApp.dispensers, { getStickerInfo, openTransaction });
		dispenser.end();
		const opened = dispenser.submit('ABC', false, 'u1');
		await vi.waitFor(() => expect(getStickerInfo).toHaveBeenCalledOnce());
		dispenser.end();
		known({ exists: true, disabled: false });
		await vi.runAllTimersAsync();
		await opened;
		expect(openTransaction).not.toHaveBeenCalled();
		expect(toast.items).toEqual([]);
		expect(dispenser.view).toEqual({ kind: 'entry' });
		expect(await (await reloaded()).recall('u1')).toBe(false);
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
