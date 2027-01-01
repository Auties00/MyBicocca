import { SentAlreadyError, type Sent } from '#lib/data/sendOnce.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { pressOver } from '#lib/ui/steady.svelte.ts';
import { toast } from '#lib/ui/toast.svelte.ts';
import {
	DispenserRejectedError,
	PaymentUnclearError,
	closeDispenser,
	dispenserStatus,
	openDispenser,
	recordOfflineVend
} from './api.ts';
import {
	BluetoothError,
	authorizeOfflineVend,
	isBluetoothSupported,
	type OfflinePhase
} from './bluetooth.ts';
import {
	isTerminalStatus,
	parseDispenserCode,
	type OfflineDispenserQr,
	type TransactionStatus
} from './dispenser.ts';
import { describeError, dispenserErrorText } from './errors.ts';
import {
	forgetMachine,
	keepMachine,
	machineOf,
	toldBy,
	toldOf,
	toldUntil,
	unansweredNow,
	vends,
	type OpenMachine,
	type VendSent
} from './payments.ts';
import { invalidateAccount } from './session.ts';

export type DispenserError =
	| 'invalid_qr'
	| 'bill_qr'
	| 'low_balance'
	| 'rejected'
	| 'bluetooth_unsupported'
	| 'bluetooth_off'
	| 'offline_failed'
	/** The vend was recorded but the machine never got the go-ahead: the student may be charged. */
	| 'unconfirmed'
	/** Nothing says whether the vend was recorded: the student may be charged. The machine was told not to pour. */
	| 'unclear'
	/** Whether the session opened isn't known, or its status couldn't be read for too long: it may be open on the machine. */
	| 'lost';

export type DispenserView =
	| { kind: 'entry' }
	| { kind: 'opening' }
	| { kind: 'online'; transactionId: string; status: TransactionStatus }
	/** `phase` is null until the student confirms the amount (Web Bluetooth needs that click). */
	| { kind: 'offline'; qr: OfflineDispenserQr; phase: OfflinePhase | null }
	| DispenserFailure;

export interface DispenserFailure {
	kind: 'error';
	error: DispenserError;
	detail?: string;
}

const NONE: Promise<readonly Sent<VendSent>[]> = Promise.resolve([]);

/**
 * What a session does with the outside world, so it can be driven without it in tests. `from` is the
 * CoffeecApp account the student saw as they paid: another one linked since never pays.
 */
export interface DispenserApi {
	/** Opens an online machine while it is `wanted`, though those in `told` were never answered. */
	open(
		sticker: string,
		from: string,
		told: readonly Sent<VendSent>[],
		wanted: () => boolean
	): Promise<string>;
	/** The machine `from` opened, unless it is known to have ended: from another tab, or before a reload. */
	opened(from: string): Promise<OpenMachine | undefined>;
	status(transactionId: string): Promise<TransactionStatus>;
	close(transactionId: string): Promise<void>;
	/** Speaks of that machine no longer. */
	over(transactionId: string): void;
	/** Records the payment, though those in `told` were never answered. */
	recordVend(qr: OfflineDispenserQr, from: string, told: readonly Sent<VendSent>[]): Promise<void>;
	/** The payments and openings sent from any tab whose answer never came. */
	unanswered(): Promise<readonly Sent<VendSent>[]>;
	/** Tells of a machine's payment until the student has read what became of it, after a reload too. */
	keep(what: VendSent): Sent<VendSent>;
	/** Speaks of it no longer. */
	settle(sent: Sent<VendSent>): void;
	authorize: typeof authorizeOfflineVend;
	bluetoothSupported(): boolean;
	/** A session has ended: the balance has likely changed. */
	settled(): void;
	describe(error: unknown): string;
	/** Says what became of a payment whose dialog is gone. */
	tell(failure: DispenserFailure): void;
}

/** What the student is told of `sent`, never answered: machines that may be open, or a payment. */
function unansweredFailure(sent: readonly Sent<unknown>[]): DispenserFailure {
	const all = (is: (what: VendSent) => boolean) =>
		sent.length > 0 && (sent as readonly Sent<VendSent>[]).every(({ what }) => is(what));
	if (all(({ amount }) => amount === null)) return { kind: 'error', error: 'lost' };
	return { kind: 'error', error: all((what) => !!what.unconfirmed) ? 'unconfirmed' : 'unclear' };
}

/** The API bound to one account: a session never acts on another, even if the page switches. */
export function dispenserApi(
	scope: SessionScope,
	describe: (error: unknown) => string
): DispenserApi {
	return {
		open: (sticker, from, told, wanted) =>
			vends.send(
				scope.account.id,
				{ what: { amount: null }, until: toldUntil(), told },
				async () => {
					const transactionId = await openDispenser(scope, from, sticker, wanted);
					// Before the opening counts as over: a page loaded anew finds the one or the other.
					await keepMachine(scope, { uid: from, transactionId, at: Date.now() });
					return transactionId;
				},
				{ answered: () => true, refused: (error) => !(error instanceof PaymentUnclearError) }
			),
		opened: (from) => machineOf(scope, from),
		status: (transactionId) => dispenserStatus(scope, transactionId),
		// One that couldn't be closed may be open still: the next dialog looks.
		close: (transactionId) =>
			closeDispenser(scope, transactionId).then(
				() => void forgetMachine(scope, transactionId),
				() => undefined
			),
		over: (transactionId) => void forgetMachine(scope, transactionId),
		recordVend: (qr, from, told) =>
			vends.send(
				scope.account.id,
				{
					what: { amount: qr.amountMilliEuros },
					until: toldUntil(),
					told
				},
				() => recordOfflineVend(scope, from, qr),
				{ answered: () => true, refused: (error) => !(error instanceof PaymentUnclearError) }
			),
		unanswered: () => unansweredNow(vends, scope),
		keep: (what) => vends.keep(scope.account.id, { what, until: toldUntil() }),
		settle: (sent) => void vends.settle(scope.account.id, sent).catch(() => undefined),
		authorize: authorizeOfflineVend,
		bluetoothSupported: isBluetoothSupported,
		settled: () => invalidateAccount(scope),
		describe,
		tell: ({ error, detail }) => {
			const { title, body } = dispenserErrorText(error);
			toast.error(title, {
				description: detail ?? body,
				duration: 0,
				afterLock: 'same-account',
				first: error === 'unclear' || error === 'unconfirmed' || error === 'lost'
			});
		}
	};
}

// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping nothing renders
const sessions = new Map<string, DispenserSession>();

/** The account's session with a payment still out, which its next dialog shows; else a new one. */
export function dispenserSession(scope: SessionScope): DispenserSession {
	const kept = sessions.get(scope.account.id);
	if (kept?.out) return kept;
	const session = new DispenserSession(dispenserApi(scope, (error) => describeError(error)));
	sessions.set(scope.account.id, session);
	return session;
}

export interface PollingOptions {
	intervalMs: number;
	/** After this long the session is left to the machine, which closes it on its own. */
	maxMs: number;
	/** Status reads that may fail in a row before the session counts as lost. */
	maxErrors: number;
}

const DEFAULT_POLLING: PollingOptions = { intervalMs: 3_000, maxMs: 10 * 60_000, maxErrors: 5 };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Paying at one dispenser: an online machine's sticker opens a session the machine then charges
 * against, polled until it ends; an offline machine's QR is authorised over Bluetooth once the
 * student confirms the amount. A session that ends, or is replaced, stops answering: `#run` tells
 * a late reply from an older one. Only an offline machine's payment that was sent goes on when its
 * dialog is gone: nothing else starts until its end, which is then told outside the dialog.
 */
export class DispenserSession {
	view = $state.raw<DispenserView>({ kind: 'entry' });

	readonly #api: DispenserApi;
	readonly #polling: PollingOptions;
	#run = 0;
	#out = false;
	/** The dialog of the payment that is out is gone. */
	#left = false;
	/** Those never answered that the view tells of; storage may say late which they are. */
	#warned: Promise<readonly Sent<VendSent>[]> = NONE;
	/** Those the student went on from. */
	#told: Promise<readonly Sent<VendSent>[]> = NONE;

	constructor(api: DispenserApi, polling: Partial<PollingOptions> = {}) {
		this.#api = api;
		this.#polling = { ...DEFAULT_POLLING, ...polling };
	}

	/** An offline machine's payment was sent, and isn't over. */
	get out(): boolean {
		return this.#out;
	}

	/** The dialog is there again: whether a payment is still out for it to show. */
	resume(): boolean {
		this.#left = false;
		return this.#out;
	}

	/** Shows the machine `from` opened just before the page was loaded anew, or in another tab: whether there is one. */
	async reopen(from: string): Promise<boolean> {
		return this.#reopen(from, this.#polling.maxMs);
	}

	async #reopen(from: string, since = Infinity, seen = () => true): Promise<boolean> {
		const run = this.#run;
		const machine = await this.#api.opened(from);
		if (!machine || run !== this.#run || this.view.kind !== 'entry' || !seen()) return false;
		if (Date.now() - machine.at >= since) return false;
		const { transactionId, at } = machine;
		this.view = { kind: 'online', transactionId, status: 'open' };
		void this.#poll(transactionId, ++this.#run, at);
		// Left as its answer came, its opening may still count as never answered. Not waited for: the dialog is
		// to be there at once.
		void this.#api.unanswered().then((open) => {
			for (const sent of open) {
				if (sent.what.amount === null && sent.at <= at) this.#api.settle(sent);
			}
		});
		return true;
	}

	/**
	 * Shows first the machine `from` still has open, else says that one sent before this page, or in
	 * another tab, was never answered, while `seen`.
	 */
	async recall(from: string, seen: () => boolean = () => true): Promise<boolean> {
		if (await this.#reopen(from, undefined, seen)) return true;
		const run = this.#run;
		const open = await this.#api.unanswered();
		// It takes the place of the code's field and its buttons: the press under way may be on them. One
		// still open doesn't wait: that press could open a second.
		await pressOver();
		if (open.length === 0 || run !== this.#run || this.view.kind !== 'entry' || !seen())
			return false;
		this.#warned = Promise.resolve(open);
		this.view = unansweredFailure(open);
		return true;
	}

	/** The student was told of what may have been paid, and goes on. */
	goOn(): void {
		if (this.#warned !== NONE) {
			this.#told = this.#warned;
			this.#warned = NONE;
			void this.#told.then((told) => told.forEach((sent) => this.#api.settle(sent)));
		}
		this.end();
	}

	/** Something is in progress that closing the dialog would cut short. */
	get busy(): boolean {
		const view = this.view;
		return (
			view.kind === 'opening' ||
			(view.kind === 'offline' && view.phase !== null && view.phase !== 'done')
		);
	}

	/** Acts on a scanned or typed code. Below a cent of balance no machine opens. */
	async submit(raw: string, lowBalance: boolean, from: string): Promise<void> {
		if (this.#out) return;
		const parsed = parseDispenserCode(raw);
		switch (parsed.kind) {
			case 'bill':
				this.view = { kind: 'error', error: 'bill_qr' };
				return;
			case 'invalid':
				this.view = { kind: 'error', error: 'invalid_qr' };
				return;
			case 'offline':
				this.view = lowBalance
					? { kind: 'error', error: 'low_balance' }
					: !this.#api.bluetoothSupported()
						? { kind: 'error', error: 'bluetooth_unsupported' }
						: { kind: 'offline', qr: parsed.qr, phase: null };
				return;
			case 'sticker':
				if (lowBalance) this.view = { kind: 'error', error: 'low_balance' };
				else await this.#openOnline(parsed.code, from);
		}
	}

	async #openOnline(sticker: string, from: string): Promise<void> {
		const run = ++this.#run;
		this.view = { kind: 'opening' };
		try {
			const told = await toldOf(this.#told);
			// Left before it was sent: it isn't.
			const wanted = () => run === this.#run;
			if (!wanted()) return;
			const transactionId = await this.#api.open(sticker, from, told, wanted);
			if (run !== this.#run) {
				void this.#api.close(transactionId);
				return;
			}
			this.view = { kind: 'online', transactionId, status: 'open' };
			void this.#poll(transactionId, run);
		} catch (error) {
			if (error instanceof PaymentUnclearError || error instanceof SentAlreadyError) {
				const failure: DispenserFailure =
					error instanceof SentAlreadyError
						? unansweredFailure(error.sent)
						: { kind: 'error', error: 'lost' };
				this.#api.settled();
				if (run === this.#run) {
					this.#warned = toldBy(error, () => this.#api.unanswered());
					this.view = failure;
				} else this.#api.tell(failure);
				return;
			}
			if (run !== this.#run) return;
			this.view =
				error instanceof DispenserRejectedError
					? { kind: 'error', error: error.reason === 'unknown_machine' ? 'invalid_qr' : 'rejected' }
					: { kind: 'error', error: 'rejected', detail: this.#api.describe(error) };
		}
	}

	/** Follows the machine; one opened before this page, `openedAt`, is asked at once. */
	async #poll(transactionId: string, run: number, openedAt?: number): Promise<void> {
		const { intervalMs, maxMs, maxErrors } = this.#polling;
		const until = (openedAt ?? Date.now()) + maxMs;
		let errors = 0;
		for (let first = openedAt !== undefined; run === this.#run; first = false) {
			if (!first) await sleep(intervalMs);
			if (run !== this.#run) return;
			// A hidden page has nobody to tell: the machine is asked again when it is back.
			if (typeof document !== 'undefined' && document.visibilityState === 'hidden') continue;
			if (!first && Date.now() > until) {
				this.#settle(run, 'unknown');
				return;
			}
			let status: TransactionStatus;
			try {
				status = await this.#api.status(transactionId);
				errors = 0;
			} catch {
				if (++errors >= maxErrors && run === this.#run) {
					this.#run++;
					this.#warned = Promise.resolve([this.#api.keep({ amount: null })]);
					this.#api.over(transactionId);
					this.view = { kind: 'error', error: 'lost' };
					this.#api.settled();
				}
				continue;
			}
			if (run !== this.#run || this.view.kind !== 'online') return;
			if (status !== this.view.status) this.view = { ...this.view, status };
			if (isTerminalStatus(status)) {
				this.#api.over(transactionId);
				this.#api.settled();
				return;
			}
		}
	}

	#settle(run: number, status: TransactionStatus): void {
		if (run !== this.#run || this.view.kind !== 'online') return;
		this.view = { ...this.view, status };
		this.#api.over(this.view.transactionId);
		this.#api.settled();
	}

	/** Authorises the offline machine shown; call it straight from the student's click. */
	async authorizeOffline(from: string): Promise<void> {
		const view = this.view;
		if (view.kind !== 'offline' || view.phase !== null) return;
		const { qr } = view;
		const run = ++this.#run;
		// At once, before any await: a second tap finds the button gone.
		this.view = { kind: 'offline', qr, phase: 'searching' };
		try {
			await this.#api.authorize(
				qr,
				async () => {
					// Left before it was sent: it isn't.
					if (run !== this.#run) throw new BluetoothError('cancelled');
					this.#out = true;
					await this.#api.recordVend(qr, from, await toldOf(this.#told));
				},
				(phase) => {
					if (run === this.#run && this.view.kind === 'offline')
						this.view = { ...this.view, phase };
				}
			);
			this.#api.settled();
			if (this.#left) this.view = { kind: 'entry' };
		} catch (error) {
			const view = this.#failed(qr, error);
			const unanswered = error instanceof PaymentUnclearError || error instanceof SentAlreadyError;
			const unconfirmed = view.kind === 'error' && view.error === 'unconfirmed';
			if (unanswered || unconfirmed) this.#api.settled();
			const recorded =
				unconfirmed && this.#api.keep({ amount: qr.amountMilliEuros, unconfirmed: true });
			if (run !== this.#run) return;
			if (this.#left) {
				if (view.kind === 'error') this.#api.tell(view);
			} else if (recorded) this.#warned = Promise.resolve([recorded]);
			else if (unanswered) this.#warned = toldBy(error, () => this.#api.unanswered());
			this.view = this.#left ? { kind: 'entry' } : view;
		} finally {
			// One left before it was sent may end after another was begun: that one goes on.
			if (run === this.#run) {
				this.#out = false;
				this.#left = false;
			}
		}
	}

	/** Where the view goes when authorising `qr`'s machine failed. */
	#failed(qr: OfflineDispenserQr, error: unknown): DispenserView {
		// Another tab's is under way, or was never answered: this one wasn't sent.
		if (error instanceof SentAlreadyError) return unansweredFailure(error.sent);
		if (error instanceof PaymentUnclearError) return { kind: 'error', error: 'unclear' };
		if (!(error instanceof BluetoothError))
			return { kind: 'error', error: 'offline_failed', detail: this.#api.describe(error) };
		switch (error.failure) {
			case 'cancelled':
				return { kind: 'offline', qr, phase: null };
			case 'off':
				return { kind: 'error', error: 'bluetooth_off' };
			case 'unconfirmed':
				return { kind: 'error', error: 'unconfirmed' };
			default:
				return { kind: 'error', error: 'offline_failed' };
		}
	}

	/**
	 * Ends whatever is running; an open online session is closed on the server too. A payment that
	 * was sent can't be ended: it goes on, and its end is told.
	 */
	end(): void {
		if (this.#out) {
			this.#left = true;
			return;
		}
		this.#run++;
		const view = this.view;
		if (view.kind === 'online' && !isTerminalStatus(view.status)) {
			void this.#api.close(view.transactionId);
			this.#api.settled();
		}
		this.view = { kind: 'entry' };
	}
}
