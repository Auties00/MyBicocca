import { describe, expect, it } from 'vitest';
import {
	CoffeecAppError,
	type CoffeecAppCreditCard,
	type CoffeecAppSubWallet
} from '@mybicocca/data-api/coffeecapp';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import {
	accountFailure,
	brokenPasswordRules,
	cardExpiry,
	coffeecAppTagUrl,
	isBelowDispenserMinimum,
	isOfferedPaymentSystem,
	normalizeTagUid,
	parseBirthDate,
	parseSex,
	parseTopUpEuros,
	tagFailure,
	topUpWalletId
} from './model.ts';

function coffeecAppError(status: number, code?: string, serverMessage?: string) {
	return new CoffeecAppError(
		new ApiFailure(status, code, serverMessage ?? code ?? 'failed', serverMessage)
	);
}

describe('normalizeTagUid', () => {
	it('reads a UID of 4, 7 or 10 bytes in any spelling', () => {
		expect(normalizeTagUid('04:a1:b2:c3')).toBe('04A1B2C3');
		expect(normalizeTagUid('04 A1 B2 C3 D4 E5 F6')).toBe('04A1B2C3D4E5F6');
		expect(normalizeTagUid('04-a1-b2-c3-d4-e5-f6-07-08-09')).toBe('04A1B2C3D4E5F6070809');
	});

	it('reads the tag URL BitX links it by, and round-trips it', () => {
		const url = coffeecAppTagUrl('04A1B2C3D4E5F6');
		expect(url).toBe('https://tags.n-and.tech/v1/tags/04A1B2C3D4E5F6');
		expect(normalizeTagUid(url)).toBe('04A1B2C3D4E5F6');
	});

	it('refuses other lengths and non-hex', () => {
		expect(normalizeTagUid('04A1B2')).toBeNull();
		expect(normalizeTagUid('04A1B2C3D4')).toBeNull();
		expect(normalizeTagUid('ZZA1B2C3')).toBeNull();
		expect(normalizeTagUid('')).toBeNull();
	});
});

describe('cardExpiry', () => {
	it.each([
		['2028-09-30T00:00:00Z', '09/28'],
		['2028-12-31', '12/28'],
		['09/28', '09/28'],
		['0928', '0928'],
		['2028-13-01', '2028-13-01'],
		[null, null]
	])('%s is shown as %s', (sent, shown) => {
		expect(
			cardExpiry({ expiry: null, expDate: null, expiration: sent } as CoffeecAppCreditCard)
		).toBe(shown);
	});
});

describe('wallet', () => {
	it('tops up the wallet the app does: the first not tied to a merchant', () => {
		const sub = (id: string | null, merchantUId: string | null = null): CoffeecAppSubWallet => ({
			id,
			type: null,
			balance: 0,
			currency: 'EUR',
			displayName: null,
			isPrivate: false,
			merchantUId
		});
		const wallet = (subWallets: CoffeecAppSubWallet[]) => ({ totalBalance: 0, subWallets });
		expect(topUpWalletId(wallet([sub('shop', 'm1'), sub('main')]))).toBe('main');
		expect(topUpWalletId(wallet([sub(null), sub('shop', 'm1')]))).toBe('shop');
		expect(topUpWalletId(wallet([]))).toBeNull();
		expect(topUpWalletId(null)).toBeNull();
	});

	it('blocks the dispensers below a cent', () => {
		expect(isBelowDispenserMinimum({ totalBalance: 9, subWallets: [] })).toBe(true);
		expect(isBelowDispenserMinimum({ totalBalance: 10, subWallets: [] })).toBe(false);
		expect(isBelowDispenserMinimum(null)).toBe(false);
	});

	it('reads a typed top-up in euros, to the cent, within range', () => {
		expect(parseTopUpEuros('12')).toBe(12_000);
		expect(parseTopUpEuros('7,50')).toBe(7_500);
		expect(parseTopUpEuros('7.55')).toBe(7_550);
		expect(parseTopUpEuros('7.555')).toBeNull();
		expect(parseTopUpEuros('0.5')).toBeNull();
		expect(parseTopUpEuros('151')).toBeNull();
		expect(parseTopUpEuros('abc')).toBeNull();
	});

	it('offers https checkouts, not Apple Pay', () => {
		const system = (id: string, uri: string | null) => ({ id, displayName: id, uri });
		expect(isOfferedPaymentSystem(system('PayPal', 'https://paypal.com/x'))).toBe(true);
		expect(isOfferedPaymentSystem(system('ApplePay', 'https://apple.com/x'))).toBe(false);
		expect(isOfferedPaymentSystem(system('Satispay', 'satispay://pay'))).toBe(false);
		expect(isOfferedPaymentSystem(system('Other', null))).toBe(false);
	});
});

describe('account', () => {
	it('checks a new password against every BitX rule', () => {
		expect(brokenPasswordRules('Abcdefgh123#')).toEqual([]);
		expect(brokenPasswordRules('short')).toEqual(['length', 'upper', 'digit', 'special']);
		expect(brokenPasswordRules('ABCDEFGH123#')).toEqual(['lower']);
		expect(brokenPasswordRules('Abcdefgh1234%')).toEqual(['special']);
		expect(brokenPasswordRules('Abcdefgh123#xyzwq')).toEqual(['length']);
	});

	it('reads the profile’s sex and birth date in the forms the server uses', () => {
		expect(parseSex('Femmina')).toBe('F');
		expect(parseSex('m')).toBe('M');
		expect(parseSex('x')).toBe('O');
		expect(parseSex('')).toBeNull();
		expect(parseBirthDate('2004-05-19T00:00:00')).toBe('2004-05-19');
		expect(parseBirthDate('19/05/2004')).toBe('2004-05-19');
		expect(parseBirthDate('May 2004')).toBeNull();
	});

	it('names the field BitX refused, and the tag problem', () => {
		expect(accountFailure(coffeecAppError(400, 'InvalidParams', 'oldPassword'))).toBe(
			'wrong_password'
		);
		expect(accountFailure(coffeecAppError(400, 'InvalidParams', 'oobCode'))).toBe('code');
		expect(accountFailure(coffeecAppError(500))).toBe('other');
		expect(accountFailure(new Error('x'))).toBe('other');
		expect(tagFailure(coffeecAppError(400, CoffeecAppError.ExternalIdNotExists))).toBe('invalid');
		expect(tagFailure(coffeecAppError(400, CoffeecAppError.ExternalIdAlreadyAssigned))).toBe(
			'in_use'
		);
		expect(tagFailure(coffeecAppError(500))).toBe('other');
	});
});
