/*
 * Firefox ends a page's connections as soon as the page starts to leave, Back included: an open
 * socket closes as "going away" (1001), one still connecting as 1006, and a request in flight
 * fails. The page hears of it right after `beforeunload`, but `pagehide` comes only once the next
 * page commits, seconds later on a slow network (Firefox 162: 3 s behind a 3 s answer). A page on
 * its way out has not failed, and acting on the failure (going back, reloading) would undo the
 * leaving. So from `beforeunload` on, such an end is held: `pagehide` drops it, and it counts if
 * the page is still shown `capMs` later, or takes a press or a key before then (the leaving was
 * called off: a link that opens another app, a download, a prompt declined). A "going away" with no
 * `beforeunload` before it (a server going away) is held `graceMs`. An end held, or come, while the
 * page was gone counts once the back-forward cache shows the page again.
 */

export const GOING_AWAY = 1001;
export const LEAVE_CAP_MS = 30_000;
export const LEAVE_GRACE_MS = 1_000;

export interface LeaveHoldOptions {
	now?: () => number;
	setTimer?: (run: () => void, ms: number) => unknown;
	clearTimer?: (timer: unknown) => void;
	capMs?: number;
	graceMs?: number;
}

/** What the page's leaving makes of the ends of what it holds open (see the head of this file). */
export class LeaveHold {
	readonly #now: () => number;
	readonly #setTimer: (run: () => void, ms: number) => unknown;
	readonly #clearTimer: (timer: unknown) => void;
	readonly #capMs: number;
	readonly #graceMs: number;
	#since: number | null = null;
	#gone = false;
	#lost = false;
	#held: { timer: unknown; report: () => void } | null = null;

	constructor(options: LeaveHoldOptions = {}) {
		this.#now = options.now ?? (() => performance.now());
		this.#setTimer = options.setTimer ?? ((run, ms) => setTimeout(run, ms));
		this.#clearTimer =
			options.clearTimer ?? ((timer) => clearTimeout(timer as ReturnType<typeof setTimeout>));
		this.#capMs = options.capMs ?? LEAVE_CAP_MS;
		this.#graceMs = options.graceMs ?? LEAVE_GRACE_MS;
	}

	/** `beforeunload`: the page may be leaving. */
	leaving(): void {
		this.#since = this.#now();
	}

	/** A press or a key: a page taking input is not leaving; an end held counts now. */
	staying(): void {
		this.#since = null;
		if (this.#gone || !this.#held) return;
		const { report } = this.#held;
		this.#drop();
		report();
	}

	/** `pagehide`: an end held is the leaving's, unless the page is shown again. */
	hidden(): void {
		this.#gone = true;
		if (this.#held) this.#lost = true;
		this.#drop();
	}

	/** `pageshow`: whether an end held, or come, while the page was gone counts now. */
	shown(persisted: boolean): boolean {
		if (!persisted) return false;
		this.#gone = false;
		this.#since = null;
		const lost = this.#lost;
		this.#lost = false;
		return lost;
	}

	/** An end (`goingAway`: a socket closed as 1001): `report` runs now, later, or not at all. */
	end(report: () => void, goingAway = false): void {
		if (this.#gone) {
			this.#lost = true;
			return;
		}
		const left = this.#since === null ? 0 : this.#capMs - (this.#now() - this.#since);
		if (left <= 0 && !goingAway) {
			report();
			return;
		}
		this.#drop();
		const timer = this.#setTimer(
			() => {
				this.#held = null;
				if (!this.#gone) report();
			},
			Math.max(left, goingAway ? this.#graceMs : 0)
		);
		this.#held = { timer, report };
	}

	/** A new attempt: nothing an earlier one left held or lost counts for it. */
	reset(): void {
		this.#drop();
		this.#lost = false;
	}

	#drop(): void {
		if (this.#held) this.#clearTimer(this.#held.timer);
		this.#held = null;
	}
}
