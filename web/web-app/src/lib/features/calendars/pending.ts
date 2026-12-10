/*
 * A calendar link opened before signing in: its fragment waits in this tab until the calendar,
 * where sign-in leads, opens its preview. The fragment never reaches a server.
 */

const KEY = 'mybicocca:pending-calendar';
const LEGACY_KEY = 'mybicocca:pending-folder';

export function keepPendingCalendar(fragment: string): void {
	try {
		sessionStorage.setItem(KEY, fragment);
	} catch {
		/* Private modes may refuse it: the link then has to be opened again once signed in. */
	}
}

/** The fragment waiting, which is forgotten once read. */
export function takePendingCalendar(): string | null {
	try {
		const fragment = sessionStorage.getItem(KEY) ?? sessionStorage.getItem(LEGACY_KEY);
		sessionStorage.removeItem(KEY);
		sessionStorage.removeItem(LEGACY_KEY);
		return fragment;
	} catch {
		return null;
	}
}
