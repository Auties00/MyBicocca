import { session } from '#lib/data/session.svelte.ts';
import { storageNotAnswering } from '#lib/data/storageNotAnswering.ts';
import { inSignInDocument } from '#lib/features/auth/signInDocument.ts';

/** Who is signed in decides how the sign-in pages look and where they lead. */
export async function load(): Promise<void> {
	/* E-Learning's page needs no account, and none may be read where a third party's script runs. */
	if (inSignInDocument()) return;
	await session.load();
	// Nor is the student sent to sign in again over accounts that may well be there.
	if (session.storageNotAnswering) storageNotAnswering();
}
