import { atMost } from '#lib/data/accountWrites.ts';
import { SendOnce, SentAlreadyError, type Sent } from '#lib/data/sendOnce.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { vault } from '#lib/data/vault.ts';

/** A top-up by card. */
export interface TopUpSent {
	/** In milli-euros. */
	amount: number;
}

/** A payment at an offline machine, or an online one opened: what is chosen there is then paid from the balance. */
export interface VendSent {
	/** In milli-euros; null for one opened. */
	amount: number | null;
	/** It was recorded, and the machine never got the go-ahead. */
	unconfirmed?: true;
}

/** What is kept of each until what became of it is known, for every tab and after a reload. */
export const topUps = new SendOnce<TopUpSent>('coffeecapp-topup');
export const vends = new SendOnce<VendSent>('coffeecapp-machine');

/** An online machine that was opened, and isn't known to have ended. */
export interface OpenMachine {
	/** The CoffeecApp account that pays. */
	uid: string;
	transactionId: string;
	/** When it was opened, in epoch milliseconds. */
	at: number;
}

const DAY_MS = 24 * 60 * 60_000;
const MACHINE_MS = 2_000;
const machineKey = ({ account }: SessionScope) => `acct/${account.id}/coffeecapp-open`;
/** One after the other: what is kept slowly must not come back after it was forgotten. */
let machines: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T | undefined> {
	const done = machines.then(run).catch(() => undefined);
	machines = done;
	return done;
}

/** Keeps the machine just opened, for the page loaded anew while it is; not waited for where storage is slow. */
export async function keepMachine(scope: SessionScope, machine: OpenMachine): Promise<void> {
	await atMost(
		inTurn(() => vault.set(machineKey(scope), machine)),
		MACHINE_MS
	);
}

/** The machine that `uid` opened last, unless it is known to have ended. */
export async function machineOf(
	scope: SessionScope,
	uid: string
): Promise<OpenMachine | undefined> {
	const read = await atMost(
		inTurn(() => vault.get<OpenMachine>(machineKey(scope))),
		MACHINE_MS
	);
	const machine = read.ended ? read.value : undefined;
	return machine?.uid === uid && Date.now() < machine.at + DAY_MS ? machine : undefined;
}

/** That machine has ended, or the student was told of it. */
export function forgetMachine(scope: SessionScope, transactionId?: string): Promise<unknown> {
	return inTurn(async () => {
		const kept = await vault.get<OpenMachine>(machineKey(scope));
		// Another tab may have opened the next one since.
		if (!kept || (transactionId !== undefined && kept.transactionId !== transactionId)) return;
		await vault.delete(machineKey(scope));
	});
}

/** Until when one sent now is spoken of: a student may leave at once, and come back later that day. */
export const toldUntil = (): number => Date.now() + DAY_MS;

/** Those of `once` never answered so far, for a page that tells of them: one another tab sends later is news. */
export async function unansweredNow<D>(
	once: SendOnce<D>,
	{ account }: SessionScope
): Promise<readonly Sent<D>[]> {
	return once.unansweredSoFar(account.id).catch(() => []);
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
	const { account } = scope;
	const forgetting = Promise.allSettled([
		topUps.forget(account.id),
		vends.forget(account.id),
		forgetMachine(scope)
	]);
	// Slow storage, or one under way, isn't waited for longer: it goes on by itself.
	await atMost(forgetting, FORGET_MS);
}
