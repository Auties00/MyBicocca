import { SentAlreadyError, type Sent } from '#lib/data/sendOnce.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { m } from '#lib/paraglide/messages.js';
import { toast } from '#lib/ui/toast.svelte.ts';
import { PaymentUnclearError, confirmCardRecharge, rechargeWithCard } from './api.ts';
import { describeError } from './errors.ts';
import { formatMilliEuros } from './model.ts';
import { toldBy, toldOf, toldUntil, topUps, unansweredNow, type TopUpSent } from './payments.ts';
import { invalidateAccount } from './session.ts';

export interface CardTopUp {
	/** The CoffeecApp account the student sees, which pays. */
	uid: string;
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
	/** What is kept of it until it is confirmed or given up; storage may take a while to say. */
	sent: Promise<readonly Sent<TopUpSent>[]>;
}

const NONE: Promise<readonly Sent<TopUpSent>[]> = Promise.resolve([]);

/**
 * An account's top-up by card, kept outside the page: one that is out when the student leaves is
 * still under way when they return, and no other starts before its end, in no tab (sendOnce.ts). An end
 * nobody sees in the panel is told in a toast; one nobody ever saw, as after a reload, by the next panel.
 */
export class TopUp {
	/** The card being charged. */
	cardId = $state<string | null>(null);
	/** A top-up waiting on the bank's check: until it is confirmed or given up, wherever the student goes. */
	pending = $state.raw<PendingTopUp | null>(null);
	confirming = $state(false);
	failure = $state('');
	#shown = 0;
	/** Those never answered that `failure` tells of, or told of; storage may say late which they are. */
	#told: Promise<readonly Sent<TopUpSent>[]> = NONE;

	/** Something was sent, and has no answer yet. */
	get out(): boolean {
		return this.cardId !== null || this.confirming;
	}

	/** The panel of `uid`'s CoffeecApp account is there to show it; returns what to run when it goes. */
	show(scope: SessionScope, uid?: string): () => void {
		if (uid && this.pending && this.pending.uid !== uid) {
			// One being confirmed is settled by its answer.
			if (!this.confirming) void this.#settle(scope, this.pending.sent);
			this.pending = null;
		}
		this.#shown++;
		void this.#recall(scope);
		return () => {
			if (--this.#shown === 0 && !this.out) this.failure = '';
		};
	}

	async pay(
		scope: SessionScope,
		{ uid, cardId, walletId, amount, locale }: CardTopUp
	): Promise<void> {
		if (this.out || this.pending) return;
		this.cardId = cardId;
		// The student was told of those, and goes on.
		this.dismiss(scope);
		try {
			const told = await toldOf(this.#told);
			const result = await topUps.send(
				scope.account.id,
				{ what: { amount }, until: toldUntil(), told },
				() => rechargeWithCard(scope, uid, cardId, walletId, amount),
				{
					// One the bank checks stays open until it is confirmed or given up.
					answered: ({ kind }) => kind === 'completed',
					refused: (error) => !(error instanceof PaymentUnclearError)
				}
			);
			if (result.kind === 'completed') this.#paid(scope, amount, locale);
			else {
				const { uid, transactionId, url } = result;
				const sent = unansweredNow(topUps, scope);
				this.pending = { uid, transactionId, amount, url, sent };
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
		const { uid, transactionId, amount, sent } = this.pending;
		this.confirming = true;
		this.failure = '';
		try {
			await confirmCardRecharge(scope, uid, transactionId);
			this.pending = null;
			void this.#settle(scope, sent);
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

	/** Gives up the one the bank checks. */
	abandon(scope: SessionScope): void {
		if (this.confirming) return;
		if (this.pending) void this.#settle(scope, this.pending.sent);
		this.pending = null;
		this.failure = '';
	}

	/** The student has read what the panel says. */
	dismiss(scope: SessionScope): void {
		void this.#settle(scope, this.#told);
		this.failure = '';
	}

	/** Says that one sent before this page, or in another tab, was never answered. */
	async #recall(scope: SessionScope): Promise<void> {
		if (this.out || this.pending) return;
		const open = await unansweredNow(topUps, scope);
		if (open.length === 0 || this.#shown === 0 || this.out || this.pending) return;
		this.#told = Promise.resolve(open);
		this.failure = m.coffeecapp_top_up_unclear();
	}

	async #settle(scope: SessionScope, told: Promise<readonly Sent<TopUpSent>[]>): Promise<void> {
		for (const one of await told) void topUps.settle(scope.account.id, one).catch(() => undefined);
	}

	#paid(scope: SessionScope, amount: number, locale: string): void {
		toast.success(m.coffeecapp_top_up_done({ amount: formatMilliEuros(amount, locale) }));
		invalidateAccount(scope);
	}

	#failed(scope: SessionScope, error: unknown, refused: string): void {
		// Another tab's is under way, or was never answered: this one wasn't sent.
		const unclear = error instanceof PaymentUnclearError || error instanceof SentAlreadyError;
		if (unclear) {
			// The balance the student is sent to is read again.
			invalidateAccount(scope);
			if (!this.pending) this.#told = toldBy(error, () => unansweredNow(topUps, scope));
		}
		const message = unclear ? m.coffeecapp_top_up_unclear() : describeError(error, refused);
		if (this.#shown > 0) this.failure = message;
		else toast.error(message, { duration: 0, afterLock: 'same-account' });
	}
}

// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping nothing renders
const byAccount = new Map<string, TopUp>();

export function topUpOf(scope: SessionScope): TopUp {
	let topUp = byAccount.get(scope.account.id);
	if (!topUp) byAccount.set(scope.account.id, (topUp = new TopUp()));
	return topUp;
}
