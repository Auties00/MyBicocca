import { error } from '@sveltejs/kit';

/**
 * The browser's storage did not answer (idb.ts), or could not be read: the student is neither signed out nor sent to sign
 * in again over accounts that may well be there; the error page says so (routes/+error.svelte).
 */
export function storageNotAnswering(): never {
	error(503, 'storage not answering', { storageNotAnswering: true });
}
