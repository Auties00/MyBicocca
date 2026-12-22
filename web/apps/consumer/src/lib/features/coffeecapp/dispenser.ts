/**
 * Where an online machine's pay session stands. `completed` is a vend that ended normally;
 * `cancelled` one the student or the machine ended without one; the other ends are failures.
 */
export type TransactionStatus =
	'open' | 'completed' | 'cancelled' | 'rejected' | 'failed' | 'error' | 'unknown';

export function parseTransactionStatus(raw: string | null | undefined): TransactionStatus {
	switch (raw?.trim().toLowerCase()) {
		case 'open':
			return 'open';
		case 'closed':
		case 'completed':
		case 'done':
		case 'success':
			return 'completed';
		case 'cancelled':
		case 'canceled':
			return 'cancelled';
		case 'rejected':
			return 'rejected';
		case 'failed':
			return 'failed';
		case 'error':
			return 'error';
		default:
			return 'unknown';
	}
}

/** Whether polling can stop: the machine ended the session one way or another. */
export function isTerminalStatus(status: TransactionStatus): boolean {
	return status !== 'open' && status !== 'unknown';
}

/** Whether a session ended in a failure the student should hear about. */
export function isFailedStatus(status: TransactionStatus): boolean {
	return status === 'rejected' || status === 'failed' || status === 'error';
}

/**
 * The JSON QR a machine without connectivity displays. `mid` is both the machine's id and its
 * Bluetooth name; `amt` is in cents.
 */
export interface OfflineDispenserQr {
	version: number;
	machineId: string;
	transactionId: string;
	machineName: string;
	amountMilliEuros: number;
	currency: string;
	timestamp: number;
}

export function parseOfflineQr(raw: string): OfflineDispenserQr | null {
	let payload: unknown;
	try {
		payload = JSON.parse(raw.trim());
	} catch {
		return null;
	}
	if (typeof payload !== 'object' || payload === null) return null;
	const p = payload as Record<string, unknown>;
	const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
	const int = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) ? v : null);
	const version = int(p.v);
	const machineId = str(p.mid);
	const transactionId = str(p.tid);
	const machineName = str(p.n);
	const amount = int(p.amt);
	const currency = str(p.cur);
	const timestamp = int(p.ts);
	if (
		version === null ||
		!machineId ||
		!transactionId ||
		!machineName ||
		amount === null ||
		amount < 0 ||
		!currency ||
		timestamp === null
	) {
		return null;
	}
	return {
		version,
		machineId,
		transactionId,
		machineName,
		amountMilliEuros: amount * 10,
		currency,
		timestamp
	};
}

/**
 * What a scanned code asks for: an online machine's sticker, an offline machine's QR, a pagoPA
 * bill, or nothing usable.
 */
export type DispenserCode =
	| { kind: 'sticker'; code: string }
	| { kind: 'offline'; qr: OfflineDispenserQr }
	| { kind: 'bill' }
	| { kind: 'invalid' };

export function parseDispenserCode(raw: string): DispenserCode {
	const trimmed = raw.trim();
	if (!trimmed) return { kind: 'invalid' };
	// pagoPA notices carry a QR of their own; they pay a bill, not a machine.
	if (/^PAGOPA\|/i.test(trimmed)) return { kind: 'bill' };
	const offline = parseOfflineQr(trimmed);
	if (offline) return { kind: 'offline', qr: offline };
	if (trimmed.startsWith('{')) return { kind: 'invalid' };
	return { kind: 'sticker', code: trimmed };
}
