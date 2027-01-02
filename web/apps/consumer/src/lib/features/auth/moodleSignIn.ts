import { v4 as randomUUID } from 'uuid';
import {
	MOODLE_REMOTE_PATH,
	openRemoteMoodleLoginPopup,
	type MoodleTokens
} from '#lib/api/auth/moodleAuth.ts';
import {
	MOODLE_TAKEN_TTL_MS,
	canKeepHandoffs,
	dropHandoff,
	failureOf,
	holdReturn,
	openHandoff,
	takeProgress,
	takeTokens,
	takenElsewhere
} from './moodleHandoffStore.ts';
import {
	elearningErrorCode,
	remoteLoginUrl,
	resumePath,
	type ElearningErrorCode
} from './moodleSignInProtocol.ts';
import { inView } from '#lib/data/idb.ts';
import { dropReturn, keepReturn, type Departure } from './signInDocument.ts';

/**
 * A page left this soon after opening the sign-in was most likely replaced by it (an in-app
 * browser loading the new tab over this one): what is kept for it stays.
 */
const LAUNCH_GRACE_MS = 5_000;

/** What a page that came back from the sign-in found under its state. */
export interface MoodleReturn<P> {
	/** The progress kept, if it was there and fits this page. */
	progress?: P;
	tokens?: MoodleTokens;
	error: ElearningErrorCode | 'unknown' | null;
	/** The tokens were taken by another tab: the sign-in, and the setup with it, ended there. */
	elsewhere?: boolean;
	/** The browser did not answer: what is kept is still there, for this tab loaded again. */
	unanswered?: boolean;
}

/**
 * One tab's E-Learning sign-ins (see `moodleHandoffStore.ts`): the state they open under, sealed
 * with the progress `snapshot` gives at each opening; and, on the page they come back to, what
 * was left under it.
 */
export class MoodleSignIn<P> {
	/** The states this tab opened sign-ins under. */
	readonly #states = new Set<string>();
	/** This tab's state, until one of its sign-ins goes through. */
	#state: string | undefined;
	/** Ends what is still kept of the state this page came back under. */
	#endReturn: (() => void) | undefined;
	/** When the sign-in was last opened, and whether this tab is going to it itself. */
	#launchedAt = 0;
	#leaving = false;
	readonly #snapshot: () => P | undefined;
	readonly #noWindow: () => void;
	/**
	 * Takes this tab to the sign-in itself (no second tab opens), the entry on screen marked with its
	 * state so that Back from the sign-in, or the sign-in done, goes on from there. Without it, the tab
	 * loads the sign-in's address.
	 */
	leaveForSignIn: ((to: Departure) => Promise<void>) | undefined;

	/** `noWindow`: no window for the sign-in, and nothing kept for this tab to go there itself. */
	constructor(snapshot: () => P | undefined, noWindow: () => void) {
		this.#snapshot = snapshot;
		this.#noWindow = noWindow;
	}

	/** Finds out whether states can be kept, so that it is known by the time the sign-in opens. */
	prepare(): void {
		canKeepHandoffs();
	}

	/**
	 * Opens the sign-in at once, inside the click, under this tab's state, and seals the progress
	 * under it as it is now. Where no tab opens, this tab goes to the sign-in itself once the state
	 * is kept (see `leaveForSignIn`). Where nothing can be kept
	 * (IndexedDB refused), the sign-in opens without a state and hands the tokens to this window
	 * alone; with no window either, `noWindow`.
	 */
	launch(): Window | null {
		if (typeof window === 'undefined') return null;
		this.#launchedAt = Date.now();
		const origin = window.location.origin;
		const progress = this.#snapshot();
		if (progress === undefined || canKeepHandoffs() === false) {
			const popup = openRemoteMoodleLoginPopup(origin);
			if (popup === null) this.#noWindow();
			return popup;
		}
		const state = this.nextState();
		this.#states.add(state);
		const back = resumePath(window.location, state);
		const popup = openRemoteMoodleLoginPopup(
			origin,
			remoteLoginUrl(origin, MOODLE_REMOTE_PATH, state, back)
		);
		const kept = openHandoff(state, progress, Date.now());
		if (popup === null) {
			void kept.then(async (ok) => {
				if (!ok) {
					this.#noWindow();
					return;
				}
				this.#leaving = true;
				this.#endReturn?.();
				const url = remoteLoginUrl(origin, MOODLE_REMOTE_PATH, state, back, true);
				if (this.leaveForSignIn) await this.leaveForSignIn({ state, url, kept });
				else window.location.assign(url);
			});
		}
		return popup;
	}

	/**
	 * Whether this page went to the sign-in itself. Shown again from the browser's back-forward
	 * cache (the sign-in done or left with Back), it is the page as it was when it left, its address
	 * the one to come back to: it loads again, and the new page goes on from the address (see `resume`).
	 */
	get leaving(): boolean {
		return this.#leaving;
	}

	/**
	 * The browser goes forward to a sign-in this tab came back from, whose state is used: the progress
	 * is sealed as it is now under a new one, as at the first departure, for the sign-in to go on
	 * under and the onboarding to come back to, at `from` (`location` is the sign-in's already).
	 * Undefined with nothing to seal.
	 */
	leaveAgain(from: { pathname: string; search: string }): Departure | undefined {
		const progress = this.#snapshot();
		if (progress === undefined || this.#leaving) return undefined;
		const state = this.nextState();
		this.#states.add(state);
		this.#leaving = true;
		const kept = openHandoff(state, progress, Date.now()).then((ok) => {
			if (ok) this.#endReturn?.();
			/* Nothing kept: this tab stays (see `signInDocument.ts`), and its next sign-in is another. */
			if (!ok) {
				this.#leaving = false;
				this.forget();
			}
			return ok;
		});
		const { origin } = window.location;
		const back = resumePath(from, state);
		return { state, url: remoteLoginUrl(origin, MOODLE_REMOTE_PATH, state, back, true), kept };
	}

	/** The state this tab's next sign-in opens under. */
	nextState(): string {
		return (this.#state ??= randomUUID());
	}

	/** Whether a sign-in's state is one this tab opened. */
	opens(state: string): boolean {
		return this.#states.has(state);
	}

	/**
	 * The page is going away (closed, or another page loaded in its place): the progress sealed for
	 * the sign-in goes with it, unless this tab is going to the sign-in itself, or was just replaced
	 * by it. What a page can't delete as it goes, the next start sweeps once expired.
	 */
	leavingPage(): void {
		if (this.#leaving || Date.now() - this.#launchedAt < LAUNCH_GRACE_MS) return;
		this.forget();
	}

	/**
	 * What a sign-in left under `state` for the page it came back to (the address names both):
	 * the progress, if it `fits` this page; then the failure the sign-in reported (`errorCode`, or
	 * noted under the state), or the tokens it left, taken once. The progress stays sealed a moment more
	 * (see `takeProgress`), for the page that may replace this one, until `finished`.
	 */
	async resume(
		state: string,
		errorCode: string | null,
		fits: (progress: P) => boolean
	): Promise<MoodleReturn<P>> {
		const release = await holdReturn(state);
		if (release === 'elsewhere') {
			dropReturn(state);
			return { error: null };
		}
		/* All stays: the tab and its entry name the state still, for the page loaded again. */
		if (release === 'unanswered') return { error: null, unanswered: true };
		// A tab that started hidden reads nothing until it is shown (idb.ts): its time is taken then.
		await inView();
		const now = Date.now();
		const progress = await takeProgress<P>(state, now);
		if (progress === 'unanswered') {
			release();
			return { error: null, unanswered: true };
		}
		const error = elearningErrorCode(errorCode) ?? (await failureOf(state, now)) ?? null;
		if (progress === undefined || !fits(progress)) {
			const elsewhere = error === null && (await takenElsewhere(state, now));
			release();
			dropReturn(state);
			void dropHandoff(state);
			return elsewhere ? { error, elsewhere } : { error };
		}
		keepReturn(state);
		const timer = setTimeout(() => this.#endReturn?.(), MOODLE_TAKEN_TTL_MS);
		this.#endReturn = () => {
			clearTimeout(timer);
			this.#endReturn = undefined;
			dropReturn(state);
			release();
			void dropHandoff(state);
		};
		const tokens = error === null ? await takeTokens(state, now) : undefined;
		if (tokens === 'failed') return { progress, error: 'signin_failed' };
		// Taken by the tab that opened the sign-in meanwhile: the setup is that tab's, not this page's.
		if (tokens === undefined && error === null && (await takenElsewhere(state, now))) {
			this.#endReturn?.();
			return { error, elsewhere: true };
		}
		return { progress, tokens, error };
	}

	/**
	 * The tokens a sign-in sealed for a state this tab opened: woken by the sign-in, or on coming
	 * back to the tab. Once only, whichever comes first; never on a page that went to the sign-in
	 * itself (the page it comes back to takes them). `failed` when none were taken and some could
	 * not be read.
	 */
	async claim(): Promise<MoodleTokens | 'failed' | undefined> {
		if (this.#leaving) return undefined;
		let failed = false;
		for (const state of [...this.#states]) {
			const tokens = await takeTokens(state, Date.now());
			if (tokens === 'failed') failed = true;
			else if (tokens !== undefined) return tokens;
		}
		return failed ? 'failed' : undefined;
	}

	/** The onboarding is over, or given up: nothing of its sign-ins stays, unless this tab is at one. */
	finished(): void {
		if (this.#leaving) return;
		this.#endReturn?.();
		this.forget();
	}

	/**
	 * Forgets the states of this tab's sign-ins and the progress sealed under them; not while this tab
	 * is at the sign-in itself, which comes back to it.
	 */
	forget(): void {
		if (this.#leaving) return;
		for (const state of this.#states) void dropHandoff(state);
		this.#states.clear();
		this.#state = undefined;
	}
}
