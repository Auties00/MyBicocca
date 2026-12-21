const STORAGE_KEY = 'mybicocca:preload-reload-at';
const DEFAULT_COOLDOWN_MS = 30_000;

let started = false;

/**
 * The browsers' words for a script or style sheet of the app that did not arrive (Chromium, Firefox,
 * Safari, and Vite's own for a page's CSS): the network failed it, or the version it belonged to is
 * gone. Not an error of the app's code, which throwing as it runs gives in its own words.
 */
const CODE_NOT_LOADED =
	/Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i;

/** Whether `error` says that some of the app's code did not load (see `CODE_NOT_LOADED`). */
export function isCodeLoadError(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error);
	return CODE_NOT_LOADED.test(message);
}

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
 * error page: then it reloads at once, within the same cooldown, and only where the cooldown can be
 * kept (with storage blocked a reload would forget it, and start over forever).
 *
 * Vite dispatches it too for a module that loaded and threw as it ran (storage blocked, a bug):
 * reloading brings the same code back, so only code that did not load is acted on. The error is
 * never cancelled: cancelled, Vite would hand SvelteKit an undefined module instead of the error,
 * and the hook in hooks.client.ts already keeps a load failure out of the error log.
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
		if (!isCodeLoadError((event as Event & { payload?: unknown }).payload)) return;

		const lastReload = readTimestamp(storage);
		if (lastReload !== null && now() - lastReload < cooldownMs) return;

		/* Starting, the page is reloaded at once, if the reload can be remembered. */
		if (isStarting()) {
			if (!writeTimestamp(storage, now())) return;
		} else {
			checking = true;
			const stale = await options.isStale().catch(() => false);
			checking = false;
			if (!stale) return;
			// A new version: the reload brings it, so it cannot repeat, remembered or not.
			writeTimestamp(storage, now());
		}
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

/** Remembers a reload; false where it cannot be (storage blocked or full). */
function writeTimestamp(storage: Pick<Storage, 'setItem'> | null, timestamp: number): boolean {
	if (!storage) return false;
	try {
		storage.setItem(STORAGE_KEY, String(timestamp));
		return true;
	} catch {
		return false;
	}
}

/**
 * For the error page of a start whose code did not load (SvelteKit loads some of it without Vite's
 * event): reloads once, as the start's own recovery does, within the same cooldown and only where
 * it can be remembered. Never once the app has started: a navigation may be under way.
 */
export function reloadIfStarting(
	options: Pick<
		PreloadRecoveryOptions,
		'storage' | 'isOnline' | 'isStarting' | 'reload' | 'now' | 'cooldownMs'
	> = {}
): boolean {
	const storage = options.storage !== undefined ? options.storage : safeSessionStorage();
	const now = options.now ?? Date.now;
	if (!(options.isStarting ?? (() => !started))()) return false;
	if (!(options.isOnline ?? (() => navigator.onLine !== false))()) return false;
	const lastReload = readTimestamp(storage);
	if (lastReload !== null && now() - lastReload < (options.cooldownMs ?? DEFAULT_COOLDOWN_MS))
		return false;
	if (!writeTimestamp(storage, now())) return false;
	(options.reload ?? (() => window.location.reload()))();
	return true;
}
