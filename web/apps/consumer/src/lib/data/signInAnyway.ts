/*
 * The student's choice to sign in though the accounts kept can't be read (startFailure.ts), offered
 * where reading them again did not help either: one damaged record would otherwise close the app. It is
 * for that failure and one sign-in: forgotten once they are read, or the sign-in is done.
 */

/** Kept for the tab: the E-Learning sign-in may leave the page and come back to a new start. */
const KEY = 'mybicocca:sign-in-unread';
let anyway = false;

export function signInAnyway(): void {
	anyway = true;
	try {
		sessionStorage.setItem(KEY, '1');
	} catch {
		// Blocked: until this page is left.
	}
}

export function signsInAnyway(): boolean {
	try {
		return anyway || sessionStorage.getItem(KEY) !== null;
	} catch {
		return anyway;
	}
}

export function forgetSignInAnyway(): void {
	anyway = false;
	try {
		sessionStorage.removeItem(KEY);
	} catch {
		// Blocked: nothing was kept.
	}
}
