import { SentAlreadyError, type Sent } from '#lib/data/sendOnce.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { m } from '#lib/paraglide/messages.js';
import { pressOver } from '#lib/ui/steady.svelte.ts';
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
	/** A confirmation got no clear answer: it may have gone through. Whether the student has read so. */
	unclear?: 'unread' | 'read';
	/** What is kept of it until it is confirmed or given up; storage may take a while to say. */
	sent: Promise<readonly Sent<TopUpSent>[]>;
}

const NONE: Promise<readonly Sent<TopUpSent>[]> = Promise.resolve([]);

/**
 * An account's top-up by card, kept outside the page: one that is out when the student leaves is
 * still under way when they return, and no other starts before its end, in no tab (sendOnce.ts). An end
 * nobody sees in the panel is told in a toast; one nobody ever saw, as after a reload, by the next panel.
 * That one may have been paid is said until the student closes it, and none is sent before that.
 */
export class TopUp {
	/** The card being charged. */
	cardId = $state<string | null>(null);
	/** A top-up waiting on the bank's check: until it is confirmed or given up, wherever the student goes. */
	pending = $state.raw<PendingTopUp | null>(null);
	confirming = $state(false);
	failure = $state('');
	/** `failure` says that one may have been paid. */
	unclear = $state(false);
	#shown = 0;
	/** Those never answered that `failure` tells of; storage may say late which they are. */
	#warned: Promise<readonly Sent<TopUpSent>[]> = NONE;
	/** Those the student closed that message of. */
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
		if (this.pending?.unclear === 'unread') this.#warn(this.pending.sent);
		void this.#recall(scope);
		return () => {
			if (--this.#shown === 0 && !this.out) this.#clear();
		};
	}

	async pay(
		scope: SessionScope,
		{ uid, cardId, walletId, amount, locale }: CardTopUp
	): Promise<void> {
		if (this.out || this.pending || this.unclear) return;
		this.cardId = cardId;
		this.#clear();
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
		const { uid, transactionId, amount, sent: before } = this.pending;
		this.confirming = true;
		if (!this.unclear) this.#clear();
		try {
			const one = { what: { amount }, until: toldUntil() };
			await topUps.send(
				scope.account.id,
				{ ...one, finishes: true },
				() =>
					confirmCardRecharge(scope, uid, transactionId).catch((error) => {
						// Anew: who closed what another tab said of it meanwhile wasn't told of this. And before
						// the next may go out.
						if (error instanceof PaymentUnclearError) topUps.keep(scope.account.id, one);
						throw error;
					}),
				{
					answered: () => true,
					refused: (error) => !(error instanceof PaymentUnclearError)
				}
			);
			this.pending = null;
			this.#clear();
			void this.#settle(scope, before);
			this.#paid(scope, amount, locale);
		} catch (error) {
			// Refused after one without a clear answer: that one may be why.
			const lost = error instanceof PaymentUnclearError;
			const unclear = lost || !!this.pending?.unclear;
			if (unclear && this.pending) {
				const sent = lost ? unansweredNow(topUps, scope) : before;
				this.pending = { ...this.pending, sent, unclear: 'unread' };
			}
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
		const sent = this.pending?.sent;
		this.pending = null;
		// It may have been paid: said until that is closed, and forgotten then.
		if (this.unclear) return;
		if (sent) void this.#settle(scope, sent);
		this.#clear();
	}

	/** The student has read what the panel says. */
	dismiss(scope: SessionScope): void {
		if (this.unclear) {
			// One the bank checks is still that: kept until it is confirmed or given up.
			if (this.pending) this.pending = { ...this.pending, unclear: 'read' };
			else {
				this.#told = this.#warned;
				void this.#settle(scope, this.#warned);
			}
		}
		this.#clear();
	}

	#warn(sent: Promise<readonly Sent<TopUpSent>[]>): void {
		this.#warned = sent;
		this.failure = m.coffeecapp_top_up_unclear();
		this.unclear = true;
	}

	#clear(): void {
		this.failure = '';
		this.unclear = false;
	}

	/** Says that one sent before this page, or in another tab, was never answered. */
	async #recall(scope: SessionScope): Promise<void> {
		if (this.out || this.pending) return;
		const open = await unansweredNow(topUps, scope);
		// Said above the button that pays: the press under way may be on it.
		await pressOver();
		if (open.length === 0 || this.#shown === 0 || this.out || this.pending) return;
		this.#warn(Promise.resolve(open));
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
		if (!unclear) {
			const message = describeError(error, refused);
			if (this.#shown > 0) this.failure = message;
			else toast.error(message, { duration: 0, afterLock: 'same-account' });
			return;
		}
		// The balance the student is sent to is read again.
		invalidateAccount(scope);
		const sent = this.pending?.sent ?? toldBy(error, () => unansweredNow(topUps, scope));
		if (this.#shown > 0) this.#warn(sent);
		else {
			toast.error(m.coffeecapp_top_up_unclear(), {
				duration: 0,
				afterLock: 'same-account',
				first: true
			});
		}
	}
}

// eslint-disable-next-line svelte/prefer-svelte-reactivity -- bookkeeping nothing renders
const byAccount = new Map<string, TopUp>();

export function topUpOf(scope: SessionScope): TopUp {
	let topUp = byAccount.get(scope.account.id);
	if (!topUp) byAccount.set(scope.account.id, (topUp = new TopUp()));
	return topUp;
}
