import { storageAnswered } from './idb.ts';
import { session } from './session.svelte.ts';
import { forgetSignInAnyway, signsInAnyway } from './signInAnyway.ts';
import { storageNotAnswering } from './storageNotAnswering.ts';
import { vault } from './vault.ts';

/**
 * Whether a sign-in could be kept: without the vault's key, or where nothing can be written, the whole
 * setup would be refused at its end.
 */
export async function canKeepSignIn(): Promise<boolean> {
	const key = 'sign-in-check';
	try {
		await vault.set(key, key);
		const kept = await vault.get<string>(key);
		await vault.delete(key);
		return kept === key;
	} catch {
		return false;
	}
}

/**
 * Throws what kept the start from showing who is signed in, for the error page at the address the
 * student asked for: only accounts known not to be there make a student signed out. Kept but not read,
 * the page reads them again; not opened for code that did not arrive, it loads that and the address again.
 */
export function throwStartFailure(): void {
	if (session.storageNotAnswering) storageNotAnswering();
	if (!session.accountsUnread) forgetSignInAnyway();
	if (session.active !== undefined) return;
	// Signed out since, here or in another tab: none is kept. The demo's account is made at the start.
	if (session.notOpened && (__DEMO__ || session.accounts.length > 0)) throw session.notOpened.error;
	if (session.accountsUnread && !signsInAnyway()) storageNotAnswering();
}

/**
 * When the accounts may be read again: once storage that gave no answer answers after all, but at once
 * where a read failed, for nothing is on its way.
 */
export function readableAgain(): Promise<void> {
	return session.accountsUnread ? Promise.resolve() : storageAnswered();
}
