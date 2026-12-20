const STORAGE_KEY = 'mybicocca:preload-reload-at';
const DEFAULT_COOLDOWN_MS = 30_000;

let started = false;

/** Called once the first page has mounted: from then on a page is left by navigating. */
export function markStarted(): void {
	started = true;
	// For the page's own guard in app.html, which reloads a start that failed to load.
	(window as Window & { __mybicoccaStarted?: boolean }).__mybicoccaStarted = true;
}

export interface PreloadRecoveryOptions {
	/** Whether the server now serves another version than the one this tab runs. */
	isStale: () => Promise<boolean>;
	/** Whether the app is still starting, its first page not yet shown. */
	isStarting?: () => boolean;
	target?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
	storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
	isOnline?: () => boolean;
	reload?: () => void;
	now?: () => number;
	cooldownMs?: number;
}

/**
 * Recovers open tabs from asset version skew after a deploy or rollback. When a lazy chunk's old
 * hash is no longer served, Vite dispatches `vite:preloadError`; reloading once fetches the fresh
 * shell and asset manifest, while a cooldown prevents loops.
 *
 * Safari and Firefox dispatch it as well for the chunks still loading when the student leaves the
 * page, and reloading then would cancel that navigation and bring the old page back. So the version
 * is checked first: the error itself goes on to whoever asked for the chunk. While the app is still
 * starting no navigation is under way, and a chunk that did not load would leave nothing but the
 * error page: then it reloads at once, within the same cooldown.
 */
export function installPreloadRecovery(options: PreloadRecoveryOptions): () => void {
	if (typeof window === 'undefined' && !options.target) return () => undefined;

	const target = options.target ?? window;
	const storage = options.storage !== undefined ? options.storage : safeSessionStorage();
	const isOnline = options.isOnline ?? (() => navigator.onLine !== false);
	const reload = options.reload ?? (() => window.location.reload());
	const now = options.now ?? Date.now;
	const cooldownMs = options.cooldownMs ?? DEFAULT_COOLDOWN_MS;
	const isStarting = options.isStarting ?? (() => !started);

	let checking = false;
	const onPreloadError = async (event: Event) => {
		if (checking || !isOnline()) return;

		const lastReload = readTimestamp(storage);
		if (lastReload !== null && now() - lastReload < cooldownMs) return;

		/* Starting, the page is reloaded at once: the error that would follow helps no one. */
		if (isStarting()) event.preventDefault();
		else {
			checking = true;
			const stale = await options.isStale().catch(() => false);
			checking = false;
			if (!stale) return;
		}

		writeTimestamp(storage, now());
		reload();
	};

	target.addEventListener('vite:preloadError', onPreloadError);
	return () => target.removeEventListener('vite:preloadError', onPreloadError);
}

function safeSessionStorage(): Storage | null {
	try {
		return window.sessionStorage;
	} catch {
		return null;
	}
}

function readTimestamp(storage: Pick<Storage, 'getItem'> | null): number | null {
	if (!storage) return null;
	try {
		const raw = storage.getItem(STORAGE_KEY);
		if (raw === null) return null;
		const parsed = Number(raw);
		return Number.isFinite(parsed) ? parsed : null;
	} catch {
		return null;
	}
}

function writeTimestamp(storage: Pick<Storage, 'setItem'> | null, timestamp: number): void {
	if (!storage) return;
	try {
		storage.setItem(STORAGE_KEY, String(timestamp));
	} catch {
		// Private browsing or blocked storage: still allow a single reload attempt.
	}
}
