import type { SessionScope } from '#lib/data/session.svelte.ts';
import { m } from '#lib/paraglide/messages.js';
import { toast } from '#lib/ui/toast.svelte.ts';
import { PaymentUnclearError, confirmCardRecharge, rechargeWithCard } from './api.ts';
import { describeError } from './errors.ts';
import { formatMilliEuros } from './model.ts';
import { invalidateAccount } from './session.ts';

export interface CardTopUp {
	cardId: string;
	walletId: string;
	/** In milli-euros. */
	amount: number;
	locale: string;
}

interface PendingTopUp {
	/** The CoffeecApp account it is for. */
	uid: string;
	transactionId: string;
	amount: number;
	/** The bank's page. */
	url: string;
	/** A confirmation got no clear answer: it may have gone through. */
	unclear?: true;
}

/**
 * An account's top-up by card, kept outside the page: one that is out when the student leaves is
 * still under way when they return, and no other starts before its end. An end nobody sees in the
 * panel is told in a toast.
 */
export class TopUp {
	/** The card being charged. */
	cardId = $state<string | null>(null);
	/** A top-up waiting on the bank's check: until it is confirmed or given up, wherever the student goes. */
	pending = $state.raw<PendingTopUp | null>(null);
	confirming = $state(false);
	failure = $state('');
	#shown = 0;

	/** Something was sent, and has no answer yet. */
	get out(): boolean {
		return this.cardId !== null || this.confirming;
	}

	/** The panel of `uid`'s CoffeecApp account is there to show it; returns what to run when it goes. */
	show(uid?: string): () => void {
		if (uid && this.pending && this.pending.uid !== uid) this.pending = null;
		this.#shown++;
		return () => {
			if (--this.#shown === 0 && !this.out) this.failure = '';
		};
	}

	async pay(scope: SessionScope, { cardId, walletId, amount, locale }: CardTopUp): Promise<void> {
		if (this.out || this.pending) return;
		this.cardId = cardId;
		this.failure = '';
		try {
			const result = await rechargeWithCard(scope, cardId, walletId, amount);
			if (result.kind === 'completed') this.#paid(scope, amount, locale);
			else {
				const { uid, transactionId, url } = result;
				this.pending = { uid, transactionId, amount, url };
			}
		} catch (error) {
			this.#failed(scope, error, m.coffeecapp_top_up_failed());
		} finally {
			this.cardId = null;
		}
	}

	/** Completes the top-up the bank has checked. */
	async confirm(scope: SessionScope, locale: string): Promise<void> {
		if (!this.pending || this.confirming) return;
		const { transactionId, amount } = this.pending;
		this.confirming = true;
		this.failure = '';
		try {
			await confirmCardRecharge(scope, transactionId);
			this.pending = null;
			this.#paid(scope, amount, locale);
		} catch (error) {
			// Refused after one without a clear answer: that one may be why.
			const unclear = error instanceof PaymentUnclearError || !!this.pending?.unclear;
			if (unclear && this.pending) this.pending = { ...this.pending, unclear };
			this.#failed(
				scope,
				unclear ? new PaymentUnclearError() : error,
				m.coffeecapp_top_up_3ds_failed()
			);
		} finally {
			this.confirming = false;
		}
	}

	abandon(): void {
		if (this.confirming) return;
		this.pending = null;
		this.failure = '';
	}

	#paid(scope: SessionScope, amount: number, locale: string): void {
		toast.success(m.coffeecapp_top_up_done({ amount: formatMilliEuros(amount, locale) }));
		invalidateAccount(scope);
	}

	#failed(scope: SessionScope, error: unknown, refused: string): void {
		const unclear = error instanceof PaymentUnclearError;
		// The balance the student is sent to is read again.
		if (unclear) invalidateAccount(scope);
		const message = unclear ? m.coffeecapp_top_up_unclear() : describeError(error, refused);
		if (this.#shown > 0) this.failure = message;
		else toast.error(message, { duration: 0, afterLock: 'same-account' });
	}
}

// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping nothing renders
const topUps = new Map<string, TopUp>();

export function topUpOf(scope: SessionScope): TopUp {
	let topUp = topUps.get(scope.account.id);
	if (!topUp) topUps.set(scope.account.id, (topUp = new TopUp()));
	return topUp;
}
