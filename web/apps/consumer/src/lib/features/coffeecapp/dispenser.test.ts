import { describe, expect, it } from 'vitest';
import {
	isTerminalStatus,
	parseDispenserCode,
	parseOfflineQr,
	parseTransactionStatus
} from './dispenser.ts';

describe('dispenser codes', () => {
	const offline = JSON.stringify({
		v: 1,
		mid: 'VM-42',
		tid: 'tx-1',
		n: 'U6 piano terra',
		amt: 50,
		cur: 'EUR',
		ts: 1_700_000_000
	});

	it('reads an offline machine’s QR, cents becoming milli-euros', () => {
		expect(parseOfflineQr(offline)).toEqual({
			version: 1,
			machineId: 'VM-42',
			transactionId: 'tx-1',
			machineName: 'U6 piano terra',
			amountMilliEuros: 500,
			currency: 'EUR',
			timestamp: 1_700_000_000
		});
		expect(parseDispenserCode(offline).kind).toBe('offline');
	});

	it('refuses an offline QR missing a field', () => {
		expect(parseOfflineQr(JSON.stringify({ v: 1, mid: 'VM-42' }))).toBeNull();
		expect(parseDispenserCode('{"v":1}').kind).toBe('invalid');
	});

	it('tells a sticker from a bill and from nothing', () => {
		expect(parseDispenserCode(' ABC123 ')).toEqual({ kind: 'sticker', code: 'ABC123' });
		expect(parseDispenserCode('PAGOPA|002|123|456|100').kind).toBe('bill');
		expect(parseDispenserCode('   ').kind).toBe('invalid');
	});

	it('reads the session status, ending on anything but open or unknown', () => {
		expect(parseTransactionStatus('OPEN')).toBe('open');
		expect(parseTransactionStatus('closed')).toBe('completed');
		expect(parseTransactionStatus('canceled')).toBe('cancelled');
		expect(parseTransactionStatus(null)).toBe('unknown');
		expect(isTerminalStatus('open')).toBe(false);
		expect(isTerminalStatus('unknown')).toBe(false);
		expect(isTerminalStatus('completed')).toBe(true);
		expect(isTerminalStatus('rejected')).toBe(true);
	});
});
