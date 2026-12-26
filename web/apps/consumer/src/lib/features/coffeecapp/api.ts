import {
	CoffeecAppError,
	decodeCoffeecAppCloseTransactionRequest,
	decodeCoffeecAppOpenTransactionRequest,
	decodeCoffeecAppStickerInfoRequest,
	type CoffeecAppBearerAuth,
	type CoffeecAppPaymentSystem
} from '@mybicocca/data-api/coffeecapp';
import { NetworkError } from '#lib/api/errors.ts';
import { toDataError, type DataError } from '#lib/data/errors.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import {
	parseTransactionStatus,
	type OfflineDispenserQr,
	type TransactionStatus
} from './dispenser.ts';
import {
	CardsPausedError,
	cardForm,
	coffeecAppTagUrl,
	isOfferedPaymentSystem,
	saysCardsPaused,
	type CoffeecAppSex
} from './model.ts';
import { forgetSession, isUnauthorized, withCoffeecAppAuth } from './session.ts';
import { withSpecDefaults } from './specDefaults.ts';

// --- Profile and contacts ---

export interface ProfileUpdate {
	name: string;
	/** ISO date, YYYY-MM-DD; null clears it. */
	birthDate: string | null;
	sex: CoffeecAppSex | null;
}

/** Sends the whole profile: the server clears whatever is sent as null. */
export function updateProfile(scope: SessionScope, update: ProfileUpdate): Promise<void> {
	return withCoffeecAppAuth(scope, (uid, auth) =>
		scope.api.coffeecApp.users.updateProfile(
			uid,
			{ name: update.name.trim(), birthDate: update.birthDate, sex: update.sex, jobId: null },
			auth
		)
	);
}

export function changePassword(
	scope: SessionScope,
	oldPassword: string,
	password: string
): Promise<void> {
	return withCoffeecAppAuth(scope, (uid, auth) =>
		scope.api.coffeecApp.users.changePassword(uid, { oldPassword, password }, auth)
	);
}

export function resendEmailVerification(scope: SessionScope): Promise<void> {
	return withCoffeecAppAuth(scope, (uid, auth) =>
		scope.api.coffeecApp.users.resendEmailVerification(uid, auth)
	);
}

export function resendPhoneVerification(scope: SessionScope): Promise<void> {
	return withCoffeecAppAuth(scope, (uid, auth) =>
		scope.api.coffeecApp.users.resendPhoneVerification(uid, auth)
	);
}

export function verifyPhoneCode(scope: SessionScope, code: string): Promise<void> {
	return withCoffeecAppAuth(scope, (uid, auth) =>
		scope.api.coffeecApp.users.verifyPhoneCode(uid, { oobCode: code.trim() }, auth)
	);
}

/** Closes the CoffeecApp account for good, then forgets its session here. */
export async function deleteAccount(scope: SessionScope): Promise<void> {
	await withCoffeecAppAuth(scope, (uid, auth) =>
		scope.api.coffeecApp.users.deleteAccount(uid, auth)
	);
	await forgetSession(scope);
}

// --- Payments ---
// `from` is the CoffeecApp account the student saw as they paid: another one linked since never pays.

/** The external top-up methods this browser can use, for an amount in milli-euros. */
export async function paymentSystems(
	scope: SessionScope,
	locale: string,
	amountMilliEuros: number
): Promise<CoffeecAppPaymentSystem[]> {
	const systems = await withCoffeecAppAuth(scope, (uid, auth) =>
		scope.api.coffeecApp.payments.getPaymentSystems(uid, locale, 'web', auth, {
			amount: amountMilliEuros
		})
	);
	return systems.filter(isOfferedPaymentSystem);
}

/** A card top-up either went through, or waits for the bank's check (3-D Secure) at `url`. */
export type RechargeResult =
	{ kind: 'completed' } | { kind: 'verify'; uid: string; transactionId: string; url: string };

/** A payment was sent and no answer says whether it went through: sent again, it might be paid twice. */
export class PaymentUnclearError extends Error {
	override readonly name = 'PaymentUnclearError';
}

/** Sends a payment: only an answer that surely refuses it, or a device known offline, leaves it unpaid. */
async function paying<T>(send: () => Promise<T>): Promise<T> {
	if (typeof navigator !== 'undefined' && navigator.onLine === false)
		throw new NetworkError('Offline', { offline: true });
	try {
		return await send();
	} catch (error) {
		if (isUnauthorized(error) || isRefusal(toDataError(error))) throw error;
		throw new PaymentUnclearError('No clear answer to a payment', { cause: error });
	}
}

/** An answer that says no, or a relay that let nothing through; 408 and 499 only say that nobody waited longer. */
function isRefusal(error: DataError): boolean {
	return error.kind === 'rejected'
		? error.status !== 408 && error.status !== 499
		: ['auth', 'forbidden', 'not_found', 'relay'].includes(error.kind);
}

/** What a top-up answered with success may say without having been paid. */
const NOT_PAID = /^(not_verified|pending|open|failed|rejected|error|cancell?ed)$/i;

export function rechargeWithCard(
	scope: SessionScope,
	from: string,
	cardId: string,
	walletId: string,
	amountMilliEuros: number
): Promise<RechargeResult> {
	return withCoffeecAppAuth(
		scope,
		async (uid, auth) => {
			const { status, nextOperation, transactionId, url } = await paying(() =>
				scope.api.coffeecApp.payments.rechargeWithCard(
					uid,
					{ amount: amountMilliEuros, cardId, walletId },
					auth
				)
			);
			if (status === 'not_verified' && nextOperation === 'retry' && transactionId && url)
				return { kind: 'verify', uid, transactionId, url };
			if (status && NOT_PAID.test(status))
				throw new PaymentUnclearError(`A top-up was answered "${status}"`);
			// Which word means paid isn't documented: another one counts as paid, and is there to be found.
			if (status?.toLowerCase() !== 'ok') console.warn('CoffeecApp answered a top-up with', status);
			return { kind: 'completed' };
		},
		from
	);
}

/** Completes a card top-up once the bank's check is done; until then nothing is credited. */
export function confirmCardRecharge(
	scope: SessionScope,
	from: string,
	transactionId: string
): Promise<void> {
	return withCoffeecAppAuth(
		scope,
		(uid, auth) =>
			paying(() => scope.api.coffeecApp.payments.confirmCardRecharge(uid, { transactionId }, auth)),
		from
	);
}

/**
 * The card provider's form for adding a card, to open in a new tab.
 *
 * @throws CardsPausedError When CoffeecApp gives none.
 */
export function addCardFormUrl(scope: SessionScope): Promise<string> {
	return withCoffeecAppAuth(scope, async (uid, auth) => {
		const answer = await scope.api.coffeecApp.payments.initAddCard(uid, auth).catch((error) => {
			throw saysCardsPaused(error) ? new CardsPausedError() : error;
		});
		return cardForm(answer.formUri);
	});
}

export function removeCard(scope: SessionScope, cardId: string): Promise<void> {
	return withCoffeecAppAuth(scope, (uid, auth) =>
		scope.api.coffeecApp.payments.removeCard(cardId, uid, auth)
	);
}

// --- Tag ---

/**
 * Links `tagUid` (hex), replacing `currentUid` if one is linked. The old tag goes first, as BitX
 * keeps one per account; if the new one is refused, the old one is put back.
 */
export function linkTag(
	scope: SessionScope,
	tagUid: string,
	currentUid: string | null
): Promise<void> {
	if (tagUid === currentUid) return Promise.resolve();
	return withCoffeecAppAuth(scope, async (uid, auth) => {
		const tags = scope.api.coffeecApp.tags;
		if (currentUid) {
			// Its answer lost, it may be gone: only linking the new one tells, and puts it back if refused.
			await removeTagIfPresent(scope, uid, auth, currentUid).catch((error: unknown) => {
				if (!['timeout', 'network'].includes(toDataError(error).kind)) throw error;
			});
		}
		try {
			await tags.addTag(uid, { uid: coffeecAppTagUrl(tagUid) }, auth);
		} catch (error) {
			if (currentUid && !isUnauthorized(error)) {
				await tags.addTag(uid, { uid: coffeecAppTagUrl(currentUid) }, auth).catch(() => {});
			}
			throw error;
		}
	});
}

export function unlinkTag(scope: SessionScope, tagUid: string): Promise<void> {
	return withCoffeecAppAuth(scope, (uid, auth) => removeTagIfPresent(scope, uid, auth, tagUid));
}

async function removeTagIfPresent(
	scope: SessionScope,
	uid: string,
	auth: CoffeecAppBearerAuth,
	tagUid: string
): Promise<void> {
	try {
		await scope.api.coffeecApp.tags.removeTag(tagUid, uid, auth);
	} catch (error) {
		if (!(error instanceof CoffeecAppError && error.status === 404)) throw error;
	}
}

// --- Dispensers ---

/** Why a dispenser could not be opened, as the page words it. */
export class DispenserRejectedError extends Error {
	override readonly name = 'DispenserRejectedError';
	constructor(readonly reason: 'unknown_machine' | 'disabled') {
		super(reason);
	}
}

/**
 * Opens a pay session on an online machine from its sticker code; returns the transaction id. Once no longer
 * `wanted`, it isn't opened: whatever is chosen at an open machine is paid by a student who may have left.
 *
 * @throws PaymentUnclearError When the machine may have been opened, and charge, all the same.
 */
export function openDispenser(
	scope: SessionScope,
	from: string,
	sticker: string,
	wanted: () => boolean
): Promise<string> {
	const code = sticker.trim();
	return withCoffeecAppAuth(
		scope,
		async (uid, auth) => {
			const dispensers = scope.api.coffeecApp.dispensers;
			const info = await dispensers.getStickerInfo(
				uid,
				withSpecDefaults(decodeCoffeecAppStickerInfoRequest, { sticker: code }),
				auth
			);
			if (!info.exists) throw new DispenserRejectedError('unknown_machine');
			if (info.disabled) throw new DispenserRejectedError('disabled');
			if (!wanted()) throw new DOMException('Left before the machine was opened', 'AbortError');
			const opened = await paying(() =>
				dispensers.openTransaction(
					uid,
					withSpecDefaults(decodeCoffeecAppOpenTransactionRequest, { sticker: code }),
					auth
				)
			);
			if (!opened.transactionId) throw new DispenserRejectedError('unknown_machine');
			return opened.transactionId;
		},
		from
	);
}

export function dispenserStatus(
	scope: SessionScope,
	transactionId: string
): Promise<TransactionStatus> {
	return withCoffeecAppAuth(scope, async (uid, auth) =>
		parseTransactionStatus(
			(await scope.api.coffeecApp.dispensers.getTransactionStatus(transactionId, uid, auth)).status
		)
	);
}

/** Ends a pay session; best effort, as the machine closes it on its own too. */
export async function closeDispenser(scope: SessionScope, transactionId: string): Promise<void> {
	await withCoffeecAppAuth(scope, (uid, auth) =>
		scope.api.coffeecApp.dispensers.closeTransaction(
			transactionId,
			uid,
			withSpecDefaults(decodeCoffeecAppCloseTransactionRequest, {}),
			auth
		)
	).catch(() => {});
}

/** Records an offline machine's vend server-side, which charges it; the machine is then told OK over Bluetooth. */
export function recordOfflineVend(
	scope: SessionScope,
	from: string,
	qr: OfflineDispenserQr
): Promise<void> {
	return withCoffeecAppAuth(
		scope,
		async (uid, auth) => {
			await paying(() =>
				scope.api.coffeecApp.dispensers.recordOfflineTransaction(
					uid,
					{
						sticker: qr.machineId,
						vends: [{ amount: qr.amountMilliEuros, currency: qr.currency, selection: '' }]
					},
					auth
				)
			);
		},
		from
	);
}
