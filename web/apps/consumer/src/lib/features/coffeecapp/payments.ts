import { atMost } from '#lib/data/accountWrites.ts';
import { SendOnce, SentAlreadyError, type Sent } from '#lib/data/sendOnce.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';

/** A top-up by card. */
export interface TopUpSent {
	/** In milli-euros. */
	amount: number;
}

/** A payment at an offline machine, or an online one opened: what is chosen there is then paid from the balance. */
export interface VendSent {
	/** In milli-euros; null for one opened. */
	amount: number | null;
}

/** What is kept of each until what became of it is known, for every tab and after a reload. */
export const topUps = new SendOnce<TopUpSent>('coffeecapp-topup');
export const vends = new SendOnce<VendSent>('coffeecapp-machine');

/** Until when one sent now is spoken of: a student may leave at once, and come back later that day. */
export const toldUntil = (): number => Date.now() + 24 * 60 * 60_000;

/** Those of `once` never answered so far, for a page that tells of them: one another tab sends later is news. */
export async function unansweredNow<D>(
	once: SendOnce<D>,
	{ account }: SessionScope
): Promise<readonly Sent<D>[]> {
	const now = Date.now();
	return (await once.unanswered(account.id).catch(() => [])).filter(({ at }) => at <= now);
}

/**
 * Those the student is told of when a send ended in `error`. A refusal names them itself: a clock set back
 * since would hide them from `unanswered`, and nothing could be sent until it caught up.
 */
export function toldBy<D>(
	error: unknown,
	unanswered: () => Promise<readonly Sent<D>[]>
): Promise<readonly Sent<D>[]> {
	return error instanceof SentAlreadyError && !error.underway
		? Promise.resolve(error.sent as readonly Sent<D>[])
		: unanswered();
}

const TOLD_MS = 2_000;

/** What `told` says, or nothing where storage is slow: then what is sent next is refused and told of again. */
export async function toldOf<D>(told: Promise<readonly Sent<D>[]>): Promise<readonly Sent<D>[]> {
	const read = await atMost(told, TOLD_MS);
	return read.ended ? read.value : [];
}

const FORGET_MS = 2_000;

/** Speaks no longer of those sent so far: the CoffeecApp account they were for is signed out. */
export async function forgetPayments(scope: SessionScope): Promise<void> {
	const forget = async <D>(once: SendOnce<D>) => {
		for (const one of await unansweredNow(once, scope)) await once.settle(scope.account.id, one);
	};
	// Slow storage, or one under way, isn't waited for longer: it goes on by itself.
	await atMost(Promise.all([forget(topUps), forget(vends)]), FORGET_MS).catch(() => undefined);
}
