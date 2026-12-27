/** How often to look for a newer version, in ms, while there is work it would have to wait for. */
const LOOK_EVERY = 1000;

/**
 * Lets a newer version take over at once. The browser gives it the app when the last page of this one
 * has closed and this worker has no event left unfinished: a download that hangs would hold it back
 * for minutes, and the student who opens the app again would still get the old version. So as soon as
 * a newer version waits, nothing this worker does in the background counts any more.
 *
 * Known limit: the answer to a page load (navigation.ts) is not background work, and still counts. When
 * the host never answers one and its tab is closed, this worker stays in charge although no page is
 * open. The app opened again does run the new version, since pages come from the network. Measured on
 * Windows: Edge gave the newer worker the app 301 s after the tab closed; Firefox had not after 13
 * minutes and 20 more openings. The worker from before the bundles does the same (Edge: 319 s).
 */
export class Handover {
	/**
	 * Whether this worker is the one in charge. The registration's `waiting` is a newer worker only
	 * then: before, it is this one. Workers cannot read their own state in every browser (Firefox).
	 */
	inCharge = false;
	#newer = false;
	readonly #version: string;
	readonly #isOneWaiting: () => boolean | undefined;
	readonly #tell: () => void;
	readonly #left = new AbortController();

	/**
	 * `isOneWaiting`: undefined where the browser shows a worker nothing of its registration. Measured:
	 * so in Firefox 115.47 and 125.0.3; shown in Firefox 162.0.2, Chromium 160 and WebKit 27.2.
	 */
	constructor(version: string, isOneWaiting: () => boolean | undefined, tell: () => void) {
		this.#version = version;
		this.#isOneWaiting = isOneWaiting;
		this.#tell = tell;
	}

	/**
	 * A page asks this worker for its files. The one waiting says once more that it is installed: an
	 * older one the browser had stopped by then, and started again since, never heard it. Pages ask at
	 * every start.
	 */
	asked(waiting: boolean): void {
		if (waiting) this.#tell();
		else this.inCharge = true;
	}

	/**
	 * A version says it is installed. Heeded only where the browser does not say so itself, from any
	 * version but this one: after a rollback the one that waits has the older number. A false word
	 * costs the downloads for offline use, until the browser starts this worker again.
	 */
	installed(version: unknown): void {
		if (typeof version !== 'string' || version === this.#version) return;
		if (this.inCharge && this.#isOneWaiting() === undefined) this.#newer = true;
	}

	/** Whether a newer version is known to wait. */
	get newer(): boolean {
		return this.#newer || !!this.#isOneWaiting();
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
				if (!this.inCharge || !this.newer) return;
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
