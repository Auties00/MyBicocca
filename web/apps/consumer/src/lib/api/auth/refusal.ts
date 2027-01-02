import type { Health } from '../health.ts';
import { AUTOLOGIN_COOLDOWN_MS } from './moodleAutologin.ts';

/*
 * When a refusal needs the student. The one rule for all that is kept for an account: Esse3's password,
 * E-Learning's key and its private token, the canteen's and the library's tokens.
 *
 * One refusal ends nothing. What was refused is sent once more, and only once it is refused again is the
 * student asked to sign in. In between:
 * - the service was found up, asked after the first refusal (`serviceHealth`); while it is down nothing
 *   is sent, nobody is asked and nothing is deleted, for however long;
 * - for the password, a minute passed: "up" says that Esse3 works, not that its sign-in does, and a
 *   sign-in that fails for a moment refuses a right password too;
 * - for the private token, six minutes: Moodle counts a request before it looks at the token, and
 *   answers one that comes sooner with "too soon", whatever the token.
 *
 * Two things stand in for what can't be had:
 * - where nobody can tell whether the service is up for 15 minutes, it is sent the second time all the
 *   same: a check that stopped working must not hide for good that a password changed;
 * - a password's second time counts before it is sent. One that got no answer (the tab closed, Esse3
 *   failing just then) was the second all the same, and there is no third: a password sent again and
 *   again could lock the student's account.
 *
 * What was refused twice is never sent again. It stays saved until the student signed in anew.
 */

export interface Refusal {
	/** When it was refused first, in epoch milliseconds. */
	at: number;
	/** How often it was sent. */
	tries: 1 | 2;
	/** Refused for good: only the student can sign in again. */
	ended?: true;
}

export const UNTOLD_MS = 15 * 60_000;
const APART_MS = {
	password: 60_000,
	key: 0,
	privateToken: AUTOLOGIN_COOLDOWN_MS,
	canteen: 0,
	library: 0
};
export type Kept = keyof typeof APART_MS;

/** How long until `kept` may be sent again after it was refused, as far as that is a matter of time. */
export function apart(kept: Kept, { at }: Refusal, now: number): number {
	// The clock was set back since: no telling how long ago that was.
	return now < at ? 0 : Math.max(0, at + APART_MS[kept] - now);
}

/** Whether `kept`, refused once, may be sent once more now. */
export async function mayTryAgain(
	kept: Kept,
	refusal: Refusal,
	health: (refusedAt: number) => Promise<Health>,
	now: () => number
): Promise<boolean> {
	if (apart(kept, refusal, now()) > 0) return false;
	const found = await health(refusal.at);
	return found === 'up' || (found === 'unknown' && now() - refusal.at >= UNTOLD_MS);
}
