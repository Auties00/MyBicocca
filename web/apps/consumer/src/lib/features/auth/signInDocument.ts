import { MOODLE_REMOTE_PATH } from '#lib/api/auth/moodleAuth.ts';

/*
 * The E-Learning sign-in has a document of its own: it runs a third party's script (Turnstile's), and
 * the app's pages hold the Esse3 password and session, or ask for them. The page a document loads
 * first says which of the two it is, for good. The entries of both share this tab's history, so the
 * browser's back and forward move between them without a load: this hears them before SvelteKit
 * does, and loads the page again instead of letting it show the other side here.
 */

/** This tab going to the sign-in itself: its one-time state, and once what it needs is sealed under it. */
export interface Departure {
	state: string;
	/** The sign-in's address under the state. */
	url: string;
	/** False where nothing could be kept: this tab then stays. */
	kept: Promise<boolean>;
}

/** The state this tab left for the sign-in under, for the page that comes back: only its name. */
const RETURN_KEY = 'moodle-return';
const ONBOARDING_PATH = '/login';
/** That state, as this document found it. */
let returned: string | undefined;

/** Whether this document is the sign-in's; undefined until `installSignInDocument`. */
let signIn: boolean | undefined;
/** This document is done, for good: it only waits for the page to load again. */
let leaving = false;
/** The sign-in this tab is going to: until what it needs is sealed, this document may still stay. */
let departure: Departure | undefined;
let again: ReturnType<typeof setTimeout> | undefined;
/** How long the load is given before its page is asked for beside it (`askAgain`). */
const ASK_MS = 4_000;
/** What was asked for first is given this much more to come. */
const ARRIVING_MS = 1_000;
/** Past this the page says that the load is slow (`onSlowToLeave`). */
const SLOW_MS = 12_000;
let late: ReturnType<typeof setTimeout> | undefined;
/** The load asked for last: what an earlier one still waits for no longer matters. */
let turn = 0;
let slow: (() => void) | undefined;
let seal: (() => Departure | undefined) | undefined;

const isAt = (pathname: string, path: string) => pathname.replace(/\/$/, '') === path;
const isSignIn = (pathname: string) => isAt(pathname, MOODLE_REMOTE_PATH);

/** Call as the app starts, before SvelteKit listens to the history. */
export function installSignInDocument(): void {
	signIn = isSignIn(window.location.pathname);
	if (!signIn) returned = readReturn();
	window.addEventListener('popstate', traversed, { capture: true });
	/* Shown again from the back-forward cache, the load it waited for having been cut short. */
	window.addEventListener('pageshow', (event) => {
		if (event.persisted && leaving) void load();
	});
}

/** Whether this document is the sign-in's, where nothing of the accounts may be read. */
export function inSignInDocument(): boolean {
	return signIn === true;
}

/** Whether this document may show the page at `pathname`. */
export function belongsHere(pathname: string): boolean {
	return !leaving && isSignIn(pathname) === inSignInDocument();
}

/** Whether this document is leaving, or about to: nothing here may write in the history. */
export function leavingDocument(): boolean {
	return leaving || departure !== undefined;
}

/**
 * How the onboarding seals its progress again, under a new state, when the browser goes forward to
 * the sign-in; undefined when it has nothing to seal yet, and the tab stays. Returns its removal.
 */
export function onForwardToSignIn(sealed: () => Departure | undefined): () => void {
	seal = sealed;
	return () => {
		if (seal === sealed) seal = undefined;
	};
}

/** Calls `heard` when this document should have gone and has not, for the page to offer a retry. */
export function onSlowToLeave(heard: () => void): () => void {
	slow = heard;
	return () => {
		if (slow === heard) slow = undefined;
	};
}

/** Loads the page the address names in a document of its own, `to` the sign-in or away from it. */
export function leaveDocument(to?: Departure): void {
	departure = to ?? departure;
	void load();
}

function traversed(event: PopStateEvent): void {
	if (belongsHere(window.location.pathname)) return;
	event.stopImmediatePropagation();
	if (!leaving && !signIn) {
		/* Sealing already: the load it ends with is for whichever entry is on screen by then. */
		if (departure !== undefined) return;
		if (seal !== undefined) {
			departure = seal();
			if (departure === undefined) {
				history.back();
				return;
			}
		}
	}
	/* Another press while the page loads again stops that load: it is asked for again. */
	void load();
}

async function load(): Promise<void> {
	if (departure !== undefined && !leaving && !(await departure.kept)) {
		/* This document stays, as it was: SvelteKit has heard every move but those to the sign-in. */
		departure = undefined;
		if (isSignIn(window.location.pathname)) history.back();
		return;
	}
	leaving = true;
	/* The entry's own state is used: the address takes the new one, only if still the sign-in's. */
	if (departure !== undefined && isSignIn(window.location.pathname))
		history.replaceState(history.state, '', departure.url);
	/* Not gone on from yet, the state this page found is for the one after it. */
	const state = departure?.state ?? returned;
	if (state !== undefined) {
		try {
			sessionStorage.setItem(RETURN_KEY, state);
		} catch {
			/* Refused: the entry it left names the state too (see `markedState`). */
		}
	}
	reload();
}

function reload(): void {
	const mine = ++turn;
	clearTimeout(again);
	clearTimeout(late);
	again = setTimeout(() => void askAgain(mine), ASK_MS);
	late = setTimeout(() => slow?.(), SLOW_MS);
	window.location.reload();
}

/*
 * A press of back or forward can stop the load and, with no page to go to by then, come to nothing
 * itself, which nothing here hears of. A load only slow must not be asked for again: that stops it,
 * and the browser may wait for its answer before it asks anew. So the same page is fetched beside it,
 * past the browser's cache and the service worker's: once that has come and the load, asked for
 * seconds before it, still has not, the load was most likely stopped.
 */
async function askAgain(mine: number): Promise<void> {
	try {
		await fetch(window.location.pathname + window.location.search, { cache: 'no-store' });
	} catch {
		return;
	}
	await new Promise((done) => setTimeout(done, ARRIVING_MS));
	if (mine === turn) window.location.reload();
}

/** The student's own retry: the same, so that it does not stop a load as slow as the page still is. */
export function retryLeaving(): Promise<void> {
	clearTimeout(again);
	return askAgain(++turn);
}

/** Whether the page was opened at its address, rather than loaded again or gone back to. */
export function openedAnew(): boolean {
	const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
	return entry?.type === 'navigate';
}

/**
 * From the sign-in back to the entry it came from; to `to`, should no page have come of it after
 * `graceMs`. Not once this document is leaving: its load may take longer. Returns its end.
 */
export function backFromSignIn(to: string, graceMs: number): () => void {
	const timer = setTimeout(() => {
		if (!leaving) window.location.replace(to);
	}, graceMs);
	history.back();
	return () => clearTimeout(timer);
}

/**
 * The state this tab comes back from the sign-in with, once, wherever in its history. Not for a page
 * opened anew at its address: the entries before it are not the onboarding's.
 */
export function takeReturn(): string | undefined {
	const state = returned;
	returned = undefined;
	return state;
}

/** Names the state again for the page that may replace this one, while its progress is still kept. */
export function keepReturn(state: string): void {
	try {
		sessionStorage.setItem(RETURN_KEY, state);
	} catch {
		/* Refused: replaced right now, this page would start over. */
	}
}

/** Ends that, unless another state was named since. */
export function dropReturn(state: string): void {
	try {
		if (sessionStorage.getItem(RETURN_KEY) === state) sessionStorage.removeItem(RETURN_KEY);
	} catch {
		/* Refused: nothing was named. */
	}
}

/*
 * Any page of the app ends it: left behind, a later onboarding of this tab would go on from it. The
 * onboarding itself does once it is done with it (`dropReturn`): replaced meanwhile, the next needs it.
 */
function readReturn(): string | undefined {
	try {
		const state = sessionStorage.getItem(RETURN_KEY) ?? undefined;
		if (!openedAnew() && isAt(window.location.pathname, ONBOARDING_PATH)) return state;
		sessionStorage.removeItem(RETURN_KEY);
		return undefined;
	} catch {
		return undefined;
	}
}
