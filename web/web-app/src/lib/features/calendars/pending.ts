/*
 * A folder link opened before signing in: its fragment waits in this tab until the calendar,
 * where sign-in leads, opens its preview. The fragment never reaches a server.
 */

const KEY = 'mybicocca:pending-folder';

export function keepPendingFolder(fragment: string): void {
	try {
		sessionStorage.setItem(KEY, fragment);
	} catch {
		/* Private modes may refuse it: the link then has to be opened again once signed in. */
	}
}

/** The fragment waiting, which is forgotten once read. */
export function takePendingFolder(): string | null {
	try {
		const fragment = sessionStorage.getItem(KEY);
		sessionStorage.removeItem(KEY);
		return fragment;
	} catch {
		return null;
	}
}
