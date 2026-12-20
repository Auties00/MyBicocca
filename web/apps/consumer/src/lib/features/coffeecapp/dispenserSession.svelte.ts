import type { SessionScope } from '#lib/data/session.svelte.ts';
import {
	DispenserRejectedError,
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
	/** The session's status couldn't be read for too long: it may still be open on the machine. */
	| 'lost';

export type DispenserView =
	| { kind: 'entry' }
	| { kind: 'opening' }
	| { kind: 'online'; transactionId: string; status: TransactionStatus }
	/** `phase` is null until the student confirms the amount (Web Bluetooth needs that click). */
	| { kind: 'offline'; qr: OfflineDispenserQr; phase: OfflinePhase | null }
	| { kind: 'error'; error: DispenserError; detail?: string };

/** What a session does with the outside world, so it can be driven without it in tests. */
export interface DispenserApi {
	open(sticker: string): Promise<string>;
	status(transactionId: string): Promise<TransactionStatus>;
	close(transactionId: string): Promise<void>;
	recordVend(qr: OfflineDispenserQr): Promise<void>;
	authorize: typeof authorizeOfflineVend;
	bluetoothSupported(): boolean;
	/** A session has ended: the balance has likely changed. */
	settled(): void;
	describe(error: unknown): string;
}

/** The API bound to one account: a session never acts on another, even if the page switches. */
export function dispenserApi(
	scope: SessionScope,
	describe: (error: unknown) => string
): DispenserApi {
	return {
		open: (sticker) => openDispenser(scope, sticker),
		status: (transactionId) => dispenserStatus(scope, transactionId),
		close: (transactionId) => closeDispenser(scope, transactionId),
		recordVend: (qr) => recordOfflineVend(scope, qr),
		authorize: authorizeOfflineVend,
		bluetoothSupported: isBluetoothSupported,
		settled: () => invalidateAccount(scope),
		describe
	};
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
 * a late reply from an older one.
 */
export class DispenserSession {
	view = $state.raw<DispenserView>({ kind: 'entry' });

	readonly #api: DispenserApi;
	readonly #polling: PollingOptions;
	#run = 0;

	constructor(api: DispenserApi, polling: Partial<PollingOptions> = {}) {
		this.#api = api;
		this.#polling = { ...DEFAULT_POLLING, ...polling };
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
	async submit(raw: string, lowBalance: boolean): Promise<void> {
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
				else await this.#openOnline(parsed.code);
		}
	}

	async #openOnline(sticker: string): Promise<void> {
		const run = ++this.#run;
		this.view = { kind: 'opening' };
		try {
			const transactionId = await this.#api.open(sticker);
			if (run !== this.#run) {
				void this.#api.close(transactionId);
				return;
			}
			this.view = { kind: 'online', transactionId, status: 'open' };
			void this.#poll(transactionId, run);
		} catch (error) {
			if (run !== this.#run) return;
			this.view =
				error instanceof DispenserRejectedError
					? { kind: 'error', error: error.reason === 'unknown_machine' ? 'invalid_qr' : 'rejected' }
					: { kind: 'error', error: 'rejected', detail: this.#api.describe(error) };
		}
	}

	async #poll(transactionId: string, run: number): Promise<void> {
		const { intervalMs, maxMs, maxErrors } = this.#polling;
		const until = Date.now() + maxMs;
		let errors = 0;
		while (run === this.#run) {
			await sleep(intervalMs);
			if (run !== this.#run) return;
			// A hidden page has nobody to tell: the machine is asked again when it is back.
			if (typeof document !== 'undefined' && document.visibilityState === 'hidden') continue;
			if (Date.now() > until) {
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
					this.view = { kind: 'error', error: 'lost' };
				}
				continue;
			}
			if (run !== this.#run || this.view.kind !== 'online') return;
			if (status !== this.view.status) this.view = { ...this.view, status };
			if (isTerminalStatus(status)) {
				this.#api.settled();
				return;
			}
		}
	}

	#settle(run: number, status: TransactionStatus): void {
		if (run !== this.#run || this.view.kind !== 'online') return;
		this.view = { ...this.view, status };
		this.#api.settled();
	}

	/** Authorises the offline machine shown; call it straight from the student's click. */
	async authorizeOffline(): Promise<void> {
		const view = this.view;
		if (view.kind !== 'offline' || view.phase !== null) return;
		const { qr } = view;
		const run = ++this.#run;
		// At once, before any await: a second tap finds the button gone.
		this.view = { kind: 'offline', qr, phase: 'searching' };
		try {
			await this.#api.authorize(
				qr,
				() => this.#api.recordVend(qr),
				(phase) => {
					if (run === this.#run && this.view.kind === 'offline')
						this.view = { ...this.view, phase };
				}
			);
			this.#api.settled();
		} catch (error) {
			if (run !== this.#run) return;
			if (error instanceof BluetoothError) {
				this.view =
					error.failure === 'cancelled'
						? { kind: 'offline', qr, phase: null }
						: {
								kind: 'error',
								error:
									error.failure === 'off'
										? 'bluetooth_off'
										: error.failure === 'unconfirmed'
											? 'unconfirmed'
											: 'offline_failed'
							};
				if (error.failure === 'unconfirmed') this.#api.settled();
				return;
			}
			this.view = { kind: 'error', error: 'offline_failed', detail: this.#api.describe(error) };
		}
	}

	/** Ends whatever is running; an open online session is closed on the server too. */
	end(): void {
		this.#run++;
		const view = this.view;
		if (view.kind === 'online' && !isTerminalStatus(view.status)) {
			void this.#api.close(view.transactionId);
			this.#api.settled();
		}
		this.view = { kind: 'entry' };
	}
}
