import type { Outcome, Source } from './catalog.ts';
import type { Span, Telemetry } from './telemetry.ts';

/**
 * Times `screen_content`: from a navigation starting to the first data a page watches arriving
 * on the screen it leads to, and where that data came from. Plain TypeScript, told about
 * navigations by the root layout and about data by the query cache.
 *
 * A navigation that starts ({@link navigating}) may still be cancelled, by a page guarding unsaved
 * work, so the screen shown keeps waiting for its data until the navigation goes ahead ({@link
 * rendering}). Svelte then mounts the new page, whose queries may find their data in memory at
 * once, before SvelteKit runs `afterNavigate`: so data that arrives once the new page renders but
 * before it is shown ({@link shown}) is kept and ends the journey as the screen shows.
 */
export class ScreenContent {
	readonly #telemetry: Telemetry;
	readonly #now: () => number;
	/** When the latest navigation to another screen started, until it renders. */
	#leaving: number | undefined;
	/** When the navigation rendering started; the page's own start for the first screen. */
	#startedAt = 0;
	/** Whether a new page is rendering and its screen is not shown yet. */
	#waiting = true;
	/** The first data the new page got before it was shown. */
	#early: { source: Source; outcome: Outcome; at: number } | undefined;
	/** The journey of the screen shown, until its data arrives. */
	#span: Span | undefined;

	constructor(telemetry: Telemetry, now: () => number) {
		this.#telemetry = telemetry;
		this.#now = now;
	}

	/** A navigation to another screen starts; until it goes ahead, the screen shown is still up. */
	navigating(): void {
		this.#leaving = this.#now();
	}

	/**
	 * The navigation goes ahead and its page is about to render, its loads done: the screen still
	 * waiting for its data was left before the data came.
	 */
	rendering(): void {
		this.#span?.stop('cancelled');
		this.#span = undefined;
		this.#startedAt = this.#leaving ?? this.#now();
		this.#leaving = undefined;
		this.#waiting = true;
		this.#early = undefined;
	}

	/** The screen named `screen` is shown: a view, and the wait for its data. */
	shown(screen: string): void {
		this.#telemetry.screen(screen);
		this.#span?.stop('cancelled');
		this.#span = undefined;
		const startedAt = this.#waiting ? this.#startedAt : this.#now();
		const early = this.#early;
		this.#waiting = false;
		this.#early = undefined;
		if (early === undefined) {
			this.#span = this.#telemetry.start('screen_content', { screen }, startedAt);
			return;
		}
		// Started as long before now as the data took to arrive, so the journey lasts that long.
		this.#telemetry
			.start('screen_content', { screen }, this.#now() - (early.at - startedAt))
			.stop(early.outcome, { source: early.source });
	}

	/** Data a page watches arrived from `source`, or failed to with `outcome`. */
	settled(source: Source, outcome: Outcome): void {
		if (this.#span !== undefined) {
			this.#span.stop(outcome, { source });
			this.#span = undefined;
		} else if (this.#waiting && this.#early === undefined) {
			this.#early = { source, outcome, at: this.#now() };
		}
	}

	/** Forgets the screen waiting for data, as turning usage data off does. */
	reset(): void {
		this.#span = undefined;
		this.#leaving = undefined;
		this.#waiting = false;
		this.#early = undefined;
	}
}
