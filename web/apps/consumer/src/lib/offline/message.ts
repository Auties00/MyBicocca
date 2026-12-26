/** What a page asks the service worker once it has started: to fetch what offline use still lacks. */
export interface KeepOffline {
	type: 'keep-offline';
	/** The version the page runs. */
	version: string;
	/** Whether the worker asked is the one waiting to take over, not the one in charge. */
	waiting: boolean;
}

export const isKeepOffline = (data: unknown): data is KeepOffline =>
	(data as Partial<KeepOffline> | null)?.type === 'keep-offline';

/**
 * What a page asks the service worker for a sign-out that got no answer: how many other tabs of the app
 * are open, stopped ones too, not counting the page asking nor the E-Learning sign-in's (answered on the
 * port it sends).
 */
export interface OtherTabs {
	type: 'other-tabs';
}

export const isOtherTabs = (data: unknown): data is OtherTabs =>
	(data as Partial<OtherTabs> | null)?.type === 'other-tabs';

/** The E-Learning sign-in's own page: it holds no account's storage, and is no tab of the app's. */
export const SIGN_IN_PAGE = /\/login\/moodle-remote\/?$/;
