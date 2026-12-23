/** What a page asks the service worker once it has started: to fetch what offline use still lacks. */
export interface KeepOffline {
	type: 'keep-offline';
	/** The version the page runs. */
	version: string;
}

export const isKeepOffline = (data: unknown): data is KeepOffline =>
	(data as Partial<KeepOffline> | null)?.type === 'keep-offline';
