/*
 * The validation link Affluences last emailed: the page that waits for it resumes after a reload,
 * for as long as the tab lives.
 */

/** A sent link is resumed after a reload while it is this fresh. */
const REQUEST_TTL_MS = 30 * 60_000;

export interface SentLink {
	uuid: string;
	email: string;
	sentAt: number;
}

const storageKey = (accountId: string) => `mybicocca:library-login:${accountId}`;

export function readSentLink(accountId: string, email: string): SentLink | undefined {
	try {
		const sent = JSON.parse(
			sessionStorage.getItem(storageKey(accountId)) ?? 'null'
		) as SentLink | null;
		return sent && sent.email === email && Date.now() - sent.sentAt < REQUEST_TTL_MS
			? sent
			: undefined;
	} catch {
		return undefined;
	}
}

export function keepSentLink(accountId: string, sent: SentLink): void {
	try {
		sessionStorage.setItem(storageKey(accountId), JSON.stringify(sent));
	} catch {
		// Private windows may refuse: the link then lasts as long as the page.
	}
}

export function forgetSentLink(accountId: string): void {
	try {
		sessionStorage.removeItem(storageKey(accountId));
	} catch {
		// Storage refused: the request was never kept either.
	}
}
