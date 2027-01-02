import { storageAnswered } from './idb.ts';
import type { QueryKey, QuerySettle } from './queryCache.ts';

/**
 * A query on screen that failed because this browser's storage gave no answer (idb.ts) loads again by
 * itself once the storage answers after all: the student did nothing wrong and has nothing to do. Once
 * only, until the query loads or fails in another way: storage that goes on failing (a full disk, a lock
 * another tab never lets go) would otherwise have the services asked again and again.
 */
export function reloadOnceStorageAnswers(
	reload: (key: QueryKey) => Promise<void>,
	answered: () => Promise<void> = storageAnswered
): (key: QueryKey, settle: QuerySettle) => void {
	const reloaded = new Set<string>();
	return (key, { source, error, observed }) => {
		if (source !== 'network') return;
		const name = key.join('/');
		if (error?.kind !== 'unknown' || !error.storageNotAnswering) {
			reloaded.delete(name);
			return;
		}
		if (!observed || reloaded.has(name)) return;
		reloaded.add(name);
		// Not where it loaded meanwhile: Retry, or the student came back to the tab.
		void answered().then(() => (reloaded.has(name) ? reload(key) : undefined));
	};
}
