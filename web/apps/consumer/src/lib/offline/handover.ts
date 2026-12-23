/** How often to look for a newer version, in ms, while there is work it would have to wait for. */
const LOOK_EVERY = 1000;

/**
 * Lets a newer version take over at once. The browser gives it the app when the last page of this one
 * has closed and this worker has no event left unfinished: a download that hangs would hold it back
 * for minutes, and the student who opens the app again would still get the old version. So as soon as
 * a newer version waits, nothing this worker does in the background counts any more.
 */
export class Handover {
	/**
	 * Whether this worker is the one in charge. The registration's `waiting` is a newer worker only
	 * then: before, it is this one. Workers cannot read their own state in every browser (Firefox).
	 */
	inCharge = false;
	readonly #isOneWaiting: () => boolean;
	readonly #left = new AbortController();

	constructor(isOneWaiting: () => boolean) {
		this.#isOneWaiting = isOneWaiting;
	}

	/** Aborted once a newer version waits: for the downloads no open page is waiting for. */
	get signal(): AbortSignal {
		return this.#left.signal;
	}

	/** For `event.waitUntil`: settles with the work, or once a newer version waits. */
	async hold(work: Promise<unknown>): Promise<void> {
		let looking: ReturnType<typeof setInterval> | undefined;
		const newer = new Promise<void>((leave) => {
			const look = () => {
				if (!this.inCharge || !this.#isOneWaiting()) return;
				this.#left.abort();
				leave();
			};
			looking = setInterval(look, LOOK_EVERY);
			look();
		});
		try {
			await Promise.race([work, newer]);
		} finally {
			clearInterval(looking);
		}
	}
}
