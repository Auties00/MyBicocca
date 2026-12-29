const STORAGE_KEY = 'mybicocca:preload-reload-at';
/** The code each reload of a start in the cooldown was made for, space-separated (app.html's too). */
const TRIED_KEY = 'mybicocca:preload-reload-for';
/** The history entry's mark of app.html's one reload of a start with storage blocked. */
const START_RELOAD_MARK = 'mybicoccaStartReload';
const DEFAULT_COOLDOWN_MS = 30_000;
/**
 * The most reloads one cooldown allows a start that each time fails further on. Chrome 91 met four
 * levels of the start's code one after the other, each cut the first time it was asked for (the
 * suite's "interrupted network"), and started after the fourth reload.
 */
export const MAX_START_RELOADS = 6;

/**
 * How much longer each reload of a start in the cooldown waits than the one before: the first runs
 * at once, the n-th n × this later. Code that is gone for good fails a different file of the same
 * level at each start (they are asked for together, and the first to fail is named), so the cap is
 * what ends it; spaced out, its six reloads take 7.5 s rather than under 2. A network that cut the
 * start's files once costs the four reloads Chrome 91 needed 3 s.
 */
export const START_RELOAD_STEP_MS = 500;

/**
 * Every reload the app makes by itself, whatever for (a start's code, a new version, app.html's
 * guard): their times in this tab, in sessionStorage and in the history entry, which a reload keeps
 * where storage is blocked. MAX_AUTO_RELOADS in AUTO_RELOAD_WINDOW_MS at most, and nothing clears
 * them: a start that seems to succeed (an error page drawn inside the root layout) must not let the
 * page reload for ever. A person's own reload is not one of them, and is never held back.
 */
const AUTO_KEY = 'mybicocca:auto-reloads';
const AUTO_MARK = 'mybicoccaAutoReloads';
export const MAX_AUTO_RELOADS = 6;
export const AUTO_RELOAD_WINDOW_MS = 10 * 60_000;

/** The history entry's state, read and replaced; null where there is none (tests, a worker). */
export type HistoryLike = Pick<History, 'state' | 'replaceState'>;

function pageHistory(): HistoryLike | null {
	return typeof history === 'undefined' ? null : history;
}

/** The times of this tab's own reloads within the window, from storage and the history entry. */
export function autoReloads(
	storage: Pick<Storage, 'getItem'> | null,
	entry: HistoryLike | null,
	now: number
): number[] {
	const times = new Set<number>();
	const add = (list: unknown) => {
		if (Array.isArray(list))
			for (const time of list)
				if (typeof time === 'number' && now - time < AUTO_RELOAD_WINDOW_MS) times.add(time);
	};
	try {
		add(JSON.parse(storage?.getItem(AUTO_KEY) ?? '[]'));
	} catch {
		// Blocked, or not ours: the history entry may still say.
	}
	try {
		const state = entry?.state as Record<string, unknown> | null | undefined;
		if (state && typeof state === 'object') add(state[AUTO_MARK]);
	} catch {
		// No history: storage alone.
	}
	return [...times].sort((a, b) => a - b);
}

/**
 * Counts a reload the app is about to make by itself, if the ceiling allows one more and it can be
 * remembered (in storage, the history entry, or both); false: no reload.
 */
export function claimAutoReload(
	storage: Pick<Storage, 'getItem' | 'setItem'> | null,
	entry: HistoryLike | null,
	now: number
): boolean {
	const recent = autoReloads(storage, entry, now);
	if (recent.length >= MAX_AUTO_RELOADS) return false;
	const times = [...recent, now];
	let kept = false;
	try {
		if (storage) {
			storage.setItem(AUTO_KEY, JSON.stringify(times));
			kept = true;
		}
	} catch {
		// Blocked: the history entry keeps it.
	}
	try {
		if (entry) {
			const state = entry.state && typeof entry.state === 'object' ? entry.state : {};
			entry.replaceState({ ...(state as object), [AUTO_MARK]: times }, '');
			kept = true;
		}
	} catch {
		// Not kept there either: then no reload.
	}
	return kept;
}

let started = false;

/**
 * The browsers' words for a script or style sheet of the app that did not arrive (Chromium, Firefox,
 * Safari, and Vite's own for a page's CSS): the network failed it, or the version it belonged to is
 * gone. Safari has words of its own for a file that came as a page, as an older host answers for one
 * it lacks. Not an error of the app's code, which throwing as it runs gives in its own words.
 */
const CODE_NOT_LOADED =
	/Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|is not a valid JavaScript MIME type|Unable to preload CSS/i;

/** Whether `error` says that some of the app's code did not load (see `CODE_NOT_LOADED`). */
export function isCodeLoadError(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error);
	return CODE_NOT_LOADED.test(message);
}

/** The address of the code an error says did not load, or '' when it names none. */
export function failedCode(error: unknown): string {
	const message = error instanceof Error ? error.message : String(error);
	return /(https?:\/\/[^\s'"]+|\/[^\s'"]+\.(?:m?js|css))/.exec(message)?.[1] ?? '';
}

/**
 * The page leaving, as app.html follows it from the very start (`window.__mybicoccaLeaving`): when
 * `beforeunload` came (`Date.now()`, 0 for never), and whether `pagehide` has. Shown again from the
 * back-forward cache, the page is back to neither.
 */
export interface Leaving {
	since: number;
	gone: boolean;
}

/** How long a reload is held for a leaving that does not end with the page gone. */
export const LEAVE_CAP_MS = 30_000;

function pageLeaving(): Leaving {
	const kept =
		typeof window === 'undefined'
			? undefined
			: (window as Window & { __mybicoccaLeaving?: Leaving }).__mybicoccaLeaving;
	return kept ?? { since: 0, gone: false };
}

export interface LeavingOptions {
	leaving?: () => Leaving;
	now?: () => number;
	later?: (run: () => void, ms: number) => void;
	/** Runs `run` at the page's next press or key (a page taking input is not leaving). */
	staying?: (run: () => void) => void;
	/** Runs `run` once the browser is online again. */
	online?: (run: () => void) => void;
	/** Whether the page is still shown (visible, not gone). */
	shown?: () => boolean;
}

function nextInput(run: () => void): void {
	if (typeof window === 'undefined') return;
	for (const type of ['pointerdown', 'keydown'])
		window.addEventListener(type, run, { capture: true, once: true, passive: true });
}

/**
 * Runs `reload` now, unless the page is leaving. From `beforeunload` (Back included) until the next
 * page commits, Firefox cuts off the code still loading, and a reload for it would undo the leaving
 * (Back taken back to the page it left). So the reload is held: it runs once the page is found to
 * stay (still here LEAVE_CAP_MS after `beforeunload`, or taking a press or a key before then: a
 * link to another app, a download, a prompt declined), and never once the page has gone. A page
 * the back-forward cache keeps does not run its timers: shown again, its start still failed, and
 * the held reload runs then. app.html does the same for the start's own code, and clears the
 * leaving at a press or a key.
 */
export function reloadUnlessLeaving(reload: () => void, options: LeavingOptions = {}): void {
	const leaving = options.leaving ?? pageLeaving;
	const now = options.now ?? Date.now;
	const later = options.later ?? ((run, ms) => void setTimeout(run, ms));
	const { since, gone } = leaving();
	const wait = since ? LEAVE_CAP_MS - (now() - since) : 0;
	if (wait <= 0 && !gone) {
		reload();
		return;
	}
	let done = false;
	const stay = () => {
		if (done || leaving().gone) return;
		done = true;
		reload();
	};
	later(stay, Math.max(wait, 0));
	(options.staying ?? nextInput)(stay);
}

/**
 * What the server says now of the code that did not load: `gone` (a 404 or 410, or a page served in
 * its place: an older host's answer for a file it no longer has; or, with no file named, another
 * version), `there` (the file, as it was), or `unreachable` (no answer: the network gone, or the
 * page being left, whose requests iOS Safari fails at once).
 */
export type ServerAnswer = 'gone' | 'there' | 'unreachable';

/**
 * Asks the server for `code` (or, with none named, for the version it serves), past every cache.
 * Only what it answers tells a version gone, which a reload cures, from a network that failed or a
 * page being left, which a reload would not cure and would undo (iOS Safari sends no
 * `beforeunload`: a start left while its code loads was reloaded back, 2 of 2 on iOS 17.5).
 */
export async function askServer(
	code: string,
	version: string | undefined,
	get: (url: string, init: RequestInit) => Promise<Response> = (url, init) => fetch(url, init),
	limitMs = ASK_LIMIT_MS
): Promise<ServerAnswer> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const answer = await Promise.race([
			get(code || '/_app/version.json', { cache: 'no-store' }).then((r) => read(r, code, version)),
			new Promise<never>(
				(_, fail) => (timer = setTimeout(() => fail(new Error('no answer')), limitMs))
			)
		]);
		if (answer === 'unreachable') return answer;
		clearTimeout(timer);
		await Promise.race([
			fetchCode(get),
			new Promise<void>((done) => (timer = setTimeout(done, FETCH_CODE_LIMIT_MS)))
		]);
		return answer;
	} catch {
		return 'unreachable';
	} finally {
		clearTimeout(timer);
	}
}

/** How long a reload waits for the code it is about to need: on a slow network it runs all the same. */
export const FETCH_CODE_LIMIT_MS = 30_000;

/** The page's requests past the browser's cache, by file (fetchCode in app.html). */
type PageAskedPast = Window & { __mybicoccaAskedPast?: Record<string, Promise<unknown> | null> };

/**
 * Fetches the code this page asked for ahead of use (Vite adds a link for each file too). Safari
 * keeps the failure of a file for the pages after this one, and imports it from there without
 * asking the network: only a fetch of the file ends that (iOS 17.5 and 26.5, where the page
 * reloaded after a 3 s drop of the network failed again, and so did each one after it). A file or
 * style sheet of the app the browser holds a page in place of is asked for past its cache too, one
 * answer for each: as fetchCode in app.html, which says why, and with it.
 */
async function fetchCode(get: (url: string, init: RequestInit) => Promise<Response>) {
	if (typeof document === 'undefined') return;
	const links = document.querySelectorAll<HTMLLinkElement>(
		'link[rel="modulepreload"], link[rel="stylesheet"]'
	);
	const own = (link: HTMLLinkElement) => link.href.startsWith(`${location.origin}/_app/`);
	const ask = async (link: HTMLLinkElement, init: RequestInit) => {
		const response = await get(link.href, init);
		await response.arrayBuffer();
		return response.headers.get('content-type') ?? '';
	};
	await Promise.all(
		[...links]
			// A browser extension's style sheet cannot be fetched.
			.filter((link) => link.rel !== 'stylesheet' || own(link))
			.map(async (link) => {
				if (!/text\/html/i.test(await ask(link, {})) || !own(link)) return;
				const asked = ((window as PageAskedPast).__mybicoccaAskedPast ??= {});
				await (asked[link.href] ??= ask(link, { cache: 'reload' }).catch((error: unknown) => {
					// Cut on its way, the network gone or the page left: no answer yet.
					asked[link.href] = null;
					throw error;
				}));
			})
	);
}

/** How long a press on Retry waits for the code before the page is loaded all the same. */
export const RETRY_LIMIT_MS = 10_000;
/** How long after its code failed: iOS Safari fails the requests of a page being left before it says so. */
export const RETRY_FAILED_MS = 1000;

/**
 * Loads the page again for a person who presses Retry on code that did not load (routes/+error.svelte),
 * its code fetched first, a new try for each file: from what the browser holds alone it would fail as
 * before, and a start that has used up its reloads never asks (as the link in app.html). Not once the
 * person has left it: `still` says whether the page that offered Retry is still the one shown.
 */
export async function retryCode(
	still: () => boolean,
	reload: () => void = () => window.location.reload(),
	get: (url: string, init: RequestInit) => Promise<Response> = (url, init) => fetch(url, init),
	leaving?: LeavingOptions
): Promise<void> {
	const asked = (window as PageAskedPast).__mybicoccaAskedPast ?? {};
	for (const file of Object.keys(asked)) asked[file] = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	await Promise.race([
		fetchCode(get).catch(() => new Promise<void>((done) => setTimeout(done, RETRY_FAILED_MS))),
		new Promise<void>((done) => (timer = setTimeout(done, RETRY_LIMIT_MS)))
	]);
	clearTimeout(timer);
	reloadUnlessLeaving(() => still() && reload(), leaving);
}

async function read(response: Response, code: string, version?: string): Promise<ServerAnswer> {
	if (response.status === 404 || response.status === 410) return 'gone';
	if (!response.ok) return 'unreachable';
	if (code)
		return /text\/html/i.test(response.headers.get('content-type') ?? '') ? 'gone' : 'there';
	try {
		const served = ((await response.json()) as { version?: unknown }).version;
		return version !== undefined && served !== version ? 'gone' : 'there';
	} catch {
		return 'unreachable';
	}
}

/**
 * When a start whose server gave no answer asks again, while the page is still shown: a short drop of
 * the network repairs itself, as a reload at once did; a page being left gets no answer each time.
 */
export const ASK_AGAIN_MS = [2000, 5000, 10_000];

/** Whether the page is still shown: visible, and not gone (`pagehide`). */
function pageShown(leaving: LeavingOptions | undefined): () => boolean {
	const left = leaving?.leaving ?? pageLeaving;
	return () =>
		!left().gone && (typeof document === 'undefined' || document.visibilityState !== 'hidden');
}

/** Runs `run` once the browser says it is online again. */
function nextOnline(run: () => void): void {
	if (typeof window === 'undefined') return;
	window.addEventListener('online', run, { once: true });
}

/**
 * How long the server is waited for before a start counts it out of reach: an answer that never
 * comes leaves the error page to say so, and the next failure free to ask again.
 */
export const ASK_LIMIT_MS = 10_000;

/** How a start asks the server before it reloads (installPreloadRecovery sets the version it runs). */
let askNow: (code: string) => Promise<ServerAnswer> = (code) => askServer(code, undefined);
/** A start's question to the server is on its way: the other code failing meanwhile is the same start's. */
let askingStart = false;

/** How long a page of the app must stay shown, with no error, for the app to count as started. */
export const STARTED_AFTER_MS = 1000;

/**
 * For routes/+layout.svelte, as the page shown changes: the app starts once a page with no error
 * has stayed STARTED_AFTER_MS (`markStarted`), never on the error page drawn inside the layout.
 * Returns what cancels the wait, for the next page.
 */
export function startWhenShown(
	error: unknown,
	later: (run: () => void, ms: number) => unknown = setTimeout,
	cancel: (timer: unknown) => void = (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)
): () => void {
	if (error) return () => undefined;
	const timer = later(markStarted, STARTED_AFTER_MS);
	return () => cancel(timer);
}

/**
 * Called once a page of the app, not the error page, has been shown for STARTED_AFTER_MS
 * (routes/+layout.svelte): from then on a page is left by navigating. Clears the list of the code a
 * start reloaded for, never the count of the app's own reloads (`claimAutoReload`).
 */
export function markStarted(): void {
	started = true;
	// The next start's reloads begin a list of their own (startMayReload).
	try {
		window.sessionStorage.removeItem(TRIED_KEY);
	} catch {
		// Nothing kept.
	}
	// And the reload a start with storage blocked made, marked in the history entry (app.html).
	try {
		const state = history.state as Record<string, unknown> | null;
		if (state && typeof state === 'object' && START_RELOAD_MARK in state) {
			const rest = { ...state };
			delete rest[START_RELOAD_MARK];
			history.replaceState(rest, '');
		}
	} catch {
		// Left as it is: the next start that fails says so instead of reloading.
	}
	// For the page's own guard in app.html, which reloads a start that failed to load.
	(window as Window & { __mybicoccaStarted?: boolean }).__mybicoccaStarted = true;
	// Its message too: said of a first try, after which the app started all the same.
	const failed = typeof document === 'undefined' ? null : document.getElementById('start-failed');
	if (failed) failed.hidden = true;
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
	/** The page leaving and the timer a held reload waits on (`reloadUnlessLeaving`). */
	leaving?: LeavingOptions;
	/** The history entry where the reloads are counted too (`claimAutoReload`); the page's own by default. */
	history?: HistoryLike | null;
	/** The version this tab runs, for the server's answer when the failed code is not named. */
	version?: string;
	/** What the server says of the code before a start reloads for it (`askServer` by default). */
	ask?: (code: string) => Promise<ServerAnswer>;
}

/**
 * Recovers open tabs from asset version skew after a deploy or rollback. When a lazy chunk's old
 * hash is no longer served, Vite dispatches `vite:preloadError`; reloading once fetches the fresh
 * shell and asset manifest, while a cooldown prevents loops.
 *
 * Safari and Firefox dispatch it as well for the chunks still loading when the student leaves the
 * page, and reloading then would cancel that navigation and bring the old page back. So the version
 * is checked first: the error itself goes on to whoever asked for the chunk. While the app is still
 * starting, a chunk that did not load would leave nothing but the error page: then it reloads at
 * once, within the same cooldown, and only where the cooldown can be kept (with storage blocked a
 * reload would forget it, and start over forever). A start can be left too (Back pressed while it
 * loads, which Firefox ends the loads of): every reload waits for the leaving (`reloadUnlessLeaving`),
 * and the cooldown is kept only for a reload that runs.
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
	const entry = options.history !== undefined ? options.history : pageHistory();
	const ask = options.ask ?? ((code: string) => askServer(code, options.version));
	askNow = ask;
	askingStart = false;

	let checking = false;
	/** A start's reload is on its way: the other code failing meanwhile is the same start's. */
	let startReloading = false;
	const onPreloadError = async (event: Event) => {
		if (checking || !isOnline()) return;
		const payload = (event as Event & { payload?: unknown }).payload;
		if (!isCodeLoadError(payload)) return;

		/* Starting, the page is reloaded, if the reload can be remembered. */
		if (isStarting()) {
			const code = failedCode(payload);
			if (startReloading || askingStart) return;
			if (!startMayReload(storage, code) || !canWrite(storage)) return;
			if (autoReloads(storage, entry, now()).length >= MAX_AUTO_RELOADS) return;
			startReloading = true;
			reloadStart(
				storage,
				entry,
				code,
				reload,
				now,
				options.leaving,
				ask,
				isStarting,
				() => (startReloading = false)
			);
			return;
		}

		// Started, with storage blocked: no reload of its own. Its count would live in the history
		// entry alone, which SvelteKit writes over at each start (Edge reloaded /map every 8 to 10 s
		// for a version the server kept calling newer): the error goes to whoever asked for the code.
		if (!canWrite(storage)) return;
		const lastReload = readTimestamp(storage);
		if (lastReload !== null && now() - lastReload < cooldownMs) return;
		checking = true;
		const stale = await options.isStale().catch(() => false);
		checking = false;
		if (!stale) return;
		reloadUnlessLeaving(() => {
			// A new version: the reload brings it. Its start begins a list of its own of the code
			// reloaded for, this reload in it: a start of the new version that fails is reloaded as one
			// further on. Counted, as every reload the app makes by itself: a server that keeps saying
			// it has a new version does not restart the page for ever.
			if (!claimAutoReload(storage, entry, now())) return;
			if (writeTimestamp(storage, now())) startTried(storage);
			reload();
		}, options.leaving);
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

/**
 * Whether a start may reload for `code` that did not load: the first time, and again only for code
 * no reload was made for since the app last started, MAX_START_RELOADS at most, however long ago
 * the last one was (a file that fails 31 s into each start, on a slow line, would otherwise restart
 * the page every 31 s for good). A browser that asks for the start's modules a level at a time
 * (Chrome 91 and 109: each level once the one above it has loaded) meets a level's failure only
 * after reloading for the one above (CI run 51100995406: the start's chunks cut, reloaded, then the
 * next ones cut, and the page left blank). Code gone for good names a new file at each start too (a
 * level's files fail together, any of them first): only the cap ends that, the reloads spaced out
 * by START_RELOAD_STEP_MS. The list is cleared once a start succeeds (`markStarted`).
 */
function startMayReload(storage: Pick<Storage, 'getItem'> | null, code: string): boolean {
	const tried = readTried(storage);
	if (tried.length === 0) return true;
	return code !== '' && tried.length < MAX_START_RELOADS && !tried.includes(code);
}

/**
 * Remembers a start's reload, and the code it was made for; false where it cannot be, or where the
 * ceiling of the app's own reloads is reached (`claimAutoReload`).
 */
function rememberStartReload(
	storage: Pick<Storage, 'getItem' | 'setItem'> | null,
	entry: HistoryLike | null,
	now: number,
	code: string
): boolean {
	const tried = readTried(storage);
	if (!canWrite(storage) || !claimAutoReload(storage, entry, now)) return false;
	if (!writeTimestamp(storage, now)) return false;
	try {
		// An unnamed code still counts: the next failure that names none is not reloaded for.
		storage?.setItem(TRIED_KEY, [...tried, code || '-'].join(' '));
		return true;
	} catch {
		return false;
	}
}

/**
 * Reloads a start for `code`, after START_RELOAD_STEP_MS for each reload of the cooldown before it,
 * once the server has answered that a reload is what helps (`askServer`: the code gone, or there and
 * cut on its way), and as `reloadUnlessLeaving` lets it. No answer, no reload: the network is gone
 * (the error page says so, with the way to load it again), or the page is being left, which iOS
 * Safari tells by nothing else in time. An answer still on its way is waited for. Unanswered, it asks
 * again while the page is still shown (ASK_AGAIN_MS, and when the browser is online again) until a
 * person acts on the page.
 */
function reloadStart(
	storage: Pick<Storage, 'getItem' | 'setItem'> | null,
	entry: HistoryLike | null,
	code: string,
	reload: () => void,
	now: () => number,
	leaving: LeavingOptions | undefined,
	ask: (code: string) => Promise<ServerAnswer>,
	isStarting: () => boolean,
	ended: () => void = () => undefined
): void {
	const before = readTried(storage).length;
	const later = leaving?.later ?? ((run, ms) => void setTimeout(run, ms));
	const shown = leaving?.shown ?? pageShown(leaving);
	let stopped = false;
	/** Questions on their way, and questions again still to come. */
	let open = 0;
	let left = 0;
	const stop = () => {
		if (stopped) return;
		stopped = true;
		askingStart = false;
		ended();
	};
	/** One question; a reload where its answer calls for one, and no more questions then. */
	const once = (first: boolean) => {
		if (stopped) return;
		open++;
		void ask(code)
			.catch((): ServerAnswer => 'unreachable')
			.then((answer) => {
				open--;
				if (stopped) return;
				if (answer === 'there' && !isStarting()) return stop();
				if (answer !== 'unreachable') {
					stopped = true;
					askingStart = false;
					reloadUnlessLeaving(() => {
						// app.html's guard reloads already, for the same start.
						if (readTried(storage).length > before) return;
						if (rememberStartReload(storage, entry, now(), code)) reload();
					}, leaving);
					return;
				}
				if (first) askAgain();
				else if (open === 0 && left === 0) stop();
			});
	};
	/** Asked again while the page is still shown: a short drop of the network ends by itself. */
	const again = () => {
		left--;
		if (stopped) return;
		if (shown()) once(false);
		else if (open === 0 && left <= 0) stop();
	};
	const askAgain = () => {
		left = ASK_AGAIN_MS.length;
		for (const ms of ASK_AGAIN_MS) later(again, ms);
		(leaving?.online ?? nextOnline)(() => {
			if (!stopped && shown()) once(false);
		});
		// The person acting first (the error page's retry, a link, a key) ends the asking.
		(leaving?.staying ?? nextInput)(stop);
	};
	const go = () => {
		askingStart = true;
		once(true);
	};
	if (before === 0) go();
	else
		(leaving?.later ?? ((run, ms) => void setTimeout(run, ms)))(go, before * START_RELOAD_STEP_MS);
}

/** What the list of a cooldown begun by a reload for a new version holds: that reload. */
export const NEW_VERSION = 'new-version';

function startTried(storage: Pick<Storage, 'setItem'> | null): void {
	try {
		storage?.setItem(TRIED_KEY, NEW_VERSION);
	} catch {
		// Nothing kept: the next failure in the cooldown waits it out.
	}
}

function readTried(storage: Pick<Storage, 'getItem'> | null): string[] {
	try {
		return (storage?.getItem(TRIED_KEY) ?? '').split(' ').filter(Boolean);
	} catch {
		return [];
	}
}

/** Whether a reload could be remembered: storage there and writable (what it holds written back). */
function canWrite(storage: Pick<Storage, 'getItem' | 'setItem'> | null): boolean {
	if (!storage) return false;
	try {
		storage.setItem(STORAGE_KEY, storage.getItem(STORAGE_KEY) ?? '0');
		return true;
	} catch {
		return false;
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
 * event): reloads as the start's own recovery does (again only for `code` further on,
 * `startMayReload`) and only where it can be remembered, and not while the start is
 * being left (`reloadUnlessLeaving`). Never once the app has started: a navigation may be under way.
 */
export function reloadIfStarting(
	options: Pick<
		PreloadRecoveryOptions,
		'storage' | 'isOnline' | 'isStarting' | 'reload' | 'now' | 'leaving' | 'history' | 'ask'
	> & {
		/** The address of the code that did not load: '' when it is not known. */
		code?: string;
	} = {}
): boolean {
	const storage = options.storage !== undefined ? options.storage : safeSessionStorage();
	const now = options.now ?? Date.now;
	const code = options.code ?? '';
	if (!(options.isStarting ?? (() => !started))()) return false;
	if (!(options.isOnline ?? (() => navigator.onLine !== false))()) return false;
	if (askingStart) return false;
	if (!startMayReload(storage, code)) return false;
	if (!canWrite(storage)) return false;
	const entry = options.history !== undefined ? options.history : pageHistory();
	if (autoReloads(storage, entry, now()).length >= MAX_AUTO_RELOADS) return false;
	const reload = options.reload ?? (() => window.location.reload());
	reloadStart(
		storage,
		entry,
		code,
		reload,
		now,
		options.leaving,
		options.ask ?? askNow,
		options.isStarting ?? (() => !started)
	);
	return true;
}
