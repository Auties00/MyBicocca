import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CoffeecAppError } from '@mybicocca/data-api/coffeecapp';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import { accountStore } from '#lib/data/accountStore.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { linkTag, rechargeWithCard } from './api.ts';
import { TAG_URL_PREFIX } from './model.ts';

vi.mock('#lib/data/query.svelte.ts', () => ({ invalidate: vi.fn() }));

const failure = (status: number, code?: string) =>
	new CoffeecAppError(new ApiFailure(status, code, code ?? `HTTP ${status}`));

let tags: { addTag: ReturnType<typeof vi.fn>; removeTag: ReturnType<typeof vi.fn> };
let payments: { rechargeWithCard: ReturnType<typeof vi.fn> };
let scope: SessionScope;

beforeEach(() => {
	vi.spyOn(accountStore, 'secrets').mockResolvedValue({
		coffeecApp: { uid: 'u1', accessToken: 'token', refreshToken: 'refresh' }
	});
	tags = { addTag: vi.fn(async () => {}), removeTag: vi.fn(async () => {}) };
	payments = { rechargeWithCard: vi.fn() };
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

	it('does nothing when the tag is the one linked', async () => {
		await linkTag(scope, 'AABBCCDD', 'AABBCCDD');
		expect(tags.removeTag).not.toHaveBeenCalled();
		expect(tags.addTag).not.toHaveBeenCalled();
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
		await expect(rechargeWithCard(scope, 'card', 'wallet', 50_000)).resolves.toEqual({
			kind: 'verify',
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
		await expect(rechargeWithCard(scope, 'card', 'wallet', 5_000)).resolves.toEqual({
			kind: 'completed'
		});
	});
});
