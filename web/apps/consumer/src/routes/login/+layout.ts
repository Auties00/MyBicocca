import { session } from '#lib/data/session.svelte.ts';
import { storageNotAnswering } from '#lib/data/storageNotAnswering.ts';

/** Who is signed in decides how the sign-in pages look and where they lead. */
export async function load(): Promise<void> {
	await session.load();
	// Nor is the student sent to sign in again over accounts that may well be there.
	if (session.storageNotAnswering) storageNotAnswering();
}
