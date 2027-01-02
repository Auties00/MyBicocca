import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoffeecAppError } from '@mybicocca/data-api/coffeecapp';
import { ApiFailure, DecodeError } from '@mybicocca/data-api/runtime';
import { beforeSent, NetworkError } from '#lib/api/errors.ts';
import { accountStore } from '#lib/data/accountStore.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { m } from '#lib/paraglide/messages.js';
import {
	PaymentUnclearError,
	addCardFormUrl,
	confirmCardRecharge,
	linkTag,
	openDispenser,
	rechargeWithCard,
	recordOfflineVend
} from './api.ts';
import type { OfflineDispenserQr } from './dispenser.ts';
import { describeError } from './errors.ts';
import { TAG_URL_PREFIX } from './model.ts';

vi.mock('#lib/data/query.svelte.ts', () => ({ invalidate: vi.fn() }));

const failure = (status: number, code?: string) =>
	new CoffeecAppError(new ApiFailure(status, code, code ?? `HTTP ${status}`));

let tags: { addTag: ReturnType<typeof vi.fn>; removeTag: ReturnType<typeof vi.fn> };
let payments: Record<'rechargeWithCard' | 'confirmCardRecharge', ReturnType<typeof vi.fn>>;
let scope: SessionScope;

afterEach(() => vi.unstubAllGlobals());

beforeEach(() => {
	vi.spyOn(accountStore, 'secrets').mockResolvedValue({
		password: 'p',
		wsToken: 'made-up',
		privateToken: 'made-up',
		coffeecApp: { uid: 'u1', accessToken: 'token', refreshToken: 'refresh' }
	});
	tags = { addTag: vi.fn(async () => {}), removeTag: vi.fn(async () => {}) };
	payments = { rechargeWithCard: vi.fn(), confirmCardRecharge: vi.fn() };
	scope = {
		account: { id: 'acct-1' },
		api: { coffeecApp: { tags, payments } }
	} as unknown as SessionScope;
});

const added = () => tags.addTag.mock.calls.map(([, body]) => (body as { uid: string }).uid);

describe('linkTag', () => {
	it('replaces the linked tag, linking the new one by its URL', async () => {
		await linkTag(scope, 'AABBCCDD', '11223344');
		expect(tags.removeTag).toHaveBeenCalledWith('11223344', 'u1', expect.anything());
		expect(added()).toEqual([`${TAG_URL_PREFIX}AABBCCDD`]);
	});

	it('puts the old tag back when the new one is refused', async () => {
		tags.addTag.mockRejectedValueOnce(failure(400, CoffeecAppError.ExternalIdAlreadyAssigned));
		await expect(linkTag(scope, 'AABBCCDD', '11223344')).rejects.toMatchObject({
			code: CoffeecAppError.ExternalIdAlreadyAssigned
		});
		expect(added()).toEqual([`${TAG_URL_PREFIX}AABBCCDD`, `${TAG_URL_PREFIX}11223344`]);
	});

	it('goes on when the old tag is already gone', async () => {
		tags.removeTag.mockRejectedValueOnce(failure(404));
		await linkTag(scope, 'AABBCCDD', '11223344');
		expect(added()).toEqual([`${TAG_URL_PREFIX}AABBCCDD`]);
	});

	it('links the new tag when the answer to removing the old one is lost: it may be gone', async () => {
		tags.removeTag.mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'));
		await linkTag(scope, 'AABBCCDD', '11223344');
		expect(added()).toEqual([`${TAG_URL_PREFIX}AABBCCDD`]);
	});

	it('keeps the old tag, asking for no new one, when removing it is refused', async () => {
		tags.removeTag.mockRejectedValueOnce(failure(400));
		await expect(linkTag(scope, 'AABBCCDD', '11223344')).rejects.toMatchObject({ status: 400 });
		expect(tags.addTag).not.toHaveBeenCalled();
	});

	it('does nothing when the tag is the one linked', async () => {
		await linkTag(scope, 'AABBCCDD', 'AABBCCDD');
		expect(tags.removeTag).not.toHaveBeenCalled();
		expect(tags.addTag).not.toHaveBeenCalled();
	});
});

describe('adding a card', () => {
	const said = async (init: () => Promise<unknown>) => {
		Object.assign(payments, { initAddCard: vi.fn(init) });
		return addCardFormUrl(scope).catch((error: unknown) => describeError(error));
	};
	const refused = (status: number, code?: string, message?: string) => async () => {
		throw new CoffeecAppError(new ApiFailure(status, code, message ?? 'failed', message));
	};
	const failed = (error: Error) => async () => {
		throw error;
	};

	it('opens the form CoffeecApp gives', async () => {
		expect(await said(async () => ({ formUri: 'https://cards.example/' }))).toBe(
			'https://cards.example/'
		);
	});

	it('renews a link refused with "null" for a reason, and opens the form', async () => {
		vi.spyOn(accountStore, 'updateSecrets').mockResolvedValue(undefined);
		const refreshToken = vi.fn(async () => ({
			uid: 'u1',
			accessToken: 'renewed',
			refreshToken: 'refresh'
		}));
		Object.assign(scope.api.coffeecApp, { oauth: { refreshToken } });
		const form = 'https://cards.example/';
		const init = vi
			.fn(async (): Promise<unknown> => ({ formUri: form }))
			.mockImplementationOnce(refused(403, CoffeecAppError.Unauthorized, 'null'));
		expect(await said(init)).toBe(form);
		expect(refreshToken).toHaveBeenCalledOnce();
	});

	it.each([
		['no form', async () => ({ formUri: null })],
		['"null" for a form', async () => ({ formUri: 'null' })],
		['nothing at all', failed(new DecodeError('nothing'))],
		['a refusal without a reason', refused(400)],
		['"null" for a reason', refused(400, undefined, 'null')],
		['a server error with "null" for a reason', refused(500, undefined, 'null')]
	])('%s: paused, and said so', async (_, init) => {
		expect(await said(init)).toBe(m.coffeecapp_cards_paused());
	});

	it.each([
		['a server error that says nothing', refused(500), () => m.common_error_unavailable()],
		['an outage', refused(503), () => m.common_error_unavailable()],
		['a refusal with a code', refused(400, 'InvalidParams'), () => m.coffeecapp_action_failed()],
		['a refusal with a reason', refused(400, undefined, 'why'), () => m.coffeecapp_action_failed()],
		[
			'no connection',
			failed(new NetworkError('gone', { offline: true })),
			() => m.common_error_offline()
		]
	])('%s: said as ever', async (_, init, expected) => {
		expect(await said(init)).toBe(expected());
	});
});

describe('rechargeWithCard', () => {
	const response = (overrides: object) => ({
		status: 'ok',
		nextOperation: null,
		transactionId: null,
		url: null,
		...overrides
	});

	it('waits for the bank when it asks to check the payment', async () => {
		payments.rechargeWithCard.mockResolvedValue(
			response({
				status: 'not_verified',
				nextOperation: 'retry',
				transactionId: 'tx-1',
				url: 'https://bank.example/3ds'
			})
		);
		await expect(rechargeWithCard(scope, 'u1', 'card', 'wallet', 50_000)).resolves.toEqual({
			kind: 'verify',
			uid: 'u1',
			transactionId: 'tx-1',
			url: 'https://bank.example/3ds'
		});
		expect(payments.rechargeWithCard).toHaveBeenCalledWith(
			'u1',
			{ amount: 50_000, cardId: 'card', walletId: 'wallet' },
			expect.anything()
		);
	});

	it('is done when the bank asks nothing', async () => {
		payments.rechargeWithCard.mockResolvedValue(response({}));
		await expect(rechargeWithCard(scope, 'u1', 'card', 'wallet', 5_000)).resolves.toEqual({
			kind: 'completed'
		});
	});
});

describe('a top-up answered with success', () => {
	it.each(['not_verified', 'failed', 'rejected', 'error', 'pending', 'Cancelled'])(
		'"%s" is not a paid one',
		async (status) => {
			payments.rechargeWithCard.mockResolvedValue({
				status,
				nextOperation: null,
				transactionId: 't1',
				url: null
			});
			await expect(rechargeWithCard(scope, 'u1', 'card', 'wallet', 5_000)).rejects.toBeInstanceOf(
				PaymentUnclearError
			);
			expect(payments.rechargeWithCard).toHaveBeenCalledOnce();
		}
	);

	it('counts as paid with a word nobody has seen, which is logged', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		payments.rechargeWithCard.mockResolvedValue({ status: 'settled' });
		expect(await rechargeWithCard(scope, 'u1', 'card', 'wallet', 5_000)).toEqual({
			kind: 'completed'
		});
		expect(warn).toHaveBeenCalledWith(expect.any(String), 'settled');
	});
});

describe('a payment without a clear answer', () => {
	const ways = [
		['paying', () => rechargeWithCard(scope, 'u1', 'card', 'wallet', 5_000), 'rechargeWithCard'],
		['confirming', () => confirmCardRecharge(scope, 'u1', 't1'), 'confirmCardRecharge']
	] as const;
	const unclear = [
		['a timeout', new DOMException('', 'TimeoutError')],
		['a lost connection', new NetworkError('gone')],
		['a 500', failure(500)],
		['a 408', failure(408)],
		['a 499', failure(499)],
		['a broken answer', new SyntaxError('Unexpected token')]
	] as const;

	it.each(
		ways.flatMap(([way, pay, name]) => unclear.map((what) => [way, ...what, pay, name] as const))
	)('%s: %s may have gone through, and is sent once', async (_way, _what, error, pay, name) => {
		payments[name].mockRejectedValue(error);
		await expect(pay()).rejects.toBeInstanceOf(PaymentUnclearError);
		expect(payments[name]).toHaveBeenCalledTimes(1);
	});

	it.each(ways)('%s: a refusal is one', async (_way, pay, name) => {
		const refused = failure(400, 'CardRefused');
		payments[name].mockRejectedValue(refused);
		await expect(pay()).rejects.toBe(refused);
	});

	it.each(ways)('%s: one that never left is not paid', async (_way, pay, name) => {
		const never = beforeSent(new NetworkError('Offline', { offline: true }));
		payments[name].mockRejectedValue(never);
		await expect(pay()).rejects.toBe(never);
	});

	it('refused as expired, and not renewed for an outage: it was not paid', async () => {
		payments.rechargeWithCard.mockRejectedValue(failure(401));
		Object.assign(scope.api.coffeecApp, {
			oauth: { refreshToken: vi.fn().mockRejectedValue(failure(503)) }
		});
		await expect(ways[0][1]()).rejects.not.toBeInstanceOf(PaymentUnclearError);
		expect(payments.rechargeWithCard).toHaveBeenCalledTimes(1);
	});
});

it('a machine opened without a transaction to follow may charge: it is no wrong code', async () => {
	Object.assign(scope.api.coffeecApp, {
		dispensers: {
			getStickerInfo: vi.fn().mockResolvedValue({ exists: true, disabled: false }),
			openTransaction: vi.fn().mockResolvedValue({ transactionId: null })
		}
	});
	await expect(openDispenser(scope, 'u1', 'ABC', () => true)).rejects.toBeInstanceOf(
		PaymentUnclearError
	);
});

describe('another CoffeecApp account linked since', () => {
	it.each([
		['a top-up', () => rechargeWithCard(scope, 'u0', 'card', 'wallet', 5_000)],
		["the bank's check", () => confirmCardRecharge(scope, 'u0', 't1')],
		['an online machine', () => openDispenser(scope, 'u0', 'ABC', () => true)],
		[
			'an offline machine',
			() =>
				recordOfflineVend(scope, 'u0', {
					machineId: 'VM-42',
					machineName: 'U6',
					amountMilliEuros: 500,
					currency: 'EUR'
				} as OfflineDispenserQr)
		]
	])('%s: nothing is sent', async (_, pay) => {
		const sent = vi.fn();
		Object.assign(scope.api.coffeecApp, {
			dispensers: { getStickerInfo: sent, openTransaction: sent, recordOfflineTransaction: sent }
		});
		await expect(pay()).rejects.not.toBeInstanceOf(PaymentUnclearError);
		for (const call of [sent, payments.rechargeWithCard, payments.confirmCardRecharge]) {
			expect(call).not.toHaveBeenCalled();
		}
	});
});
