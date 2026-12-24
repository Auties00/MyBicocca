/**
 * After storage that gave no answer answers after all (idb.ts `storageAnswered`, the late connection
 * kept): the accounts are read again and the page goes on where it is, through its layouts and so
 * through the app lock, without a reload. Where that read still gets no answer, the page is loaded
 * again once per tab (sessionStorage, and the history entry where storage is blocked); after that the
 * message stays, with its button. Never a reload loop: opens of 5 or 9 s reloaded every 8 to 9 s.
 */
export const STORAGE_RELOAD_KEY = 'mybicocca:storage-reload';
const STORAGE_RELOAD_MARK = 'mybicoccaStorageReload';

export interface ResumeOptions {
	answered: () => Promise<void>;
	/** Reads the accounts again; true when the storage answered this time. */
	retry: () => Promise<boolean>;
	/** The page again, in place: its layouts' loads run anew (SvelteKit's goto with invalidateAll). */
	goOn: () => Promise<void>;
	reload: () => void;
	storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
	history?: { state: unknown; replaceState(state: unknown, unused: string): void } | null;
}

/** Whether this tab already reloaded once for storage that did not answer. */
function reloadedBefore(options: ResumeOptions): boolean {
	try {
		if (options.storage?.getItem(STORAGE_RELOAD_KEY)) return true;
	} catch {
		// Blocked: the history entry says it.
	}
	const state = options.history?.state;
	return !!(state && typeof state === 'object' && STORAGE_RELOAD_MARK in state);
}

function markReload(options: ResumeOptions): void {
	try {
		options.storage?.setItem(STORAGE_RELOAD_KEY, String(Date.now()));
	} catch {
		// Blocked: the history entry keeps it.
	}
	try {
		const state = options.history?.state;
		options.history?.replaceState(
			{ ...(state && typeof state === 'object' ? state : {}), [STORAGE_RELOAD_MARK]: 1 },
			''
		);
	} catch {
		// Nothing kept: the reload below is then the last one this page makes by itself.
	}
}

/** Waits for the storage to answer, then goes on in place, or reloads once per tab. */
export async function resumeWhenStorageAnswers(
	options: ResumeOptions
): Promise<'went on' | 'reloaded' | 'stays'> {
	await options.answered();
	if (await options.retry().catch(() => false)) {
		await options.goOn();
		return 'went on';
	}
	if (reloadedBefore(options)) return 'stays';
	markReload(options);
	options.reload();
	return 'reloaded';
}
