import { StorageNotAnswering } from './idb.ts';

/**
 * No answer from the storage (idb.ts): nothing is known of the data, so nothing is decided on it (an
 * empty record, a forgotten PIN).
 */
export function silent(error: unknown): boolean {
	return error instanceof StorageNotAnswering;
}
