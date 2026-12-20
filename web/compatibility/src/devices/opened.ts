// Which new tab an action opened, on every platform: devices list what is new since the action
// (window handles, web view contexts) and this picks among them by address.

/** A new tab as a device lists it: its id (window handle, context) and address once it has one. */
export interface NewTab {
	id: string;
	url?: string;
}

/**
 * The tab the last action opened, among those that were not there before it: the only one; else
 * the one whose path `expect` matches. Undefined while none is there yet, or while new tabs have no
 * address yet.
 */
export function pickOpened<T extends NewTab>(fresh: T[], expect?: RegExp): T | undefined {
	if (fresh.length <= 1) return fresh[0];
	const path = (url: string) => {
		try {
			return new URL(url).pathname;
		} catch {
			return '';
		}
	};
	const expected = expect ? fresh.filter((c) => c.url && expect.test(path(c.url))) : [];
	if (expected.length === 1) return expected[0];
	if (fresh.every((c) => !c.url || c.url === 'about:blank')) return undefined;
	throw Error(
		`${fresh.length} new pages after the last action (${fresh.map((c) => c.url ?? c.id).join(', ')})${expect ? `, ${expected.length} of them at ${expect.source}` : ''}`
	);
}
