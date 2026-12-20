import type { TelemetryBatch, TelemetryEntry } from '@mybicocca/relay/protocol';
import type { DataError } from '#lib/data/errors.ts';
import {
	LIMITS,
	type Attributes,
	type Journey,
	type Outcome,
	type TelemetryEvent,
	type Vital
} from './catalog.ts';
import { outcomeOf, serviceOf } from './errors.ts';

/** How long entries wait before going out together, unless the page is hidden first. */
export const FLUSH_DELAY_MS = 30_000;

/** The most entries a batch carries, as the relay allows. */
export const MAX_ENTRIES = LIMITS.maxEventsPerBatch;

export interface TelemetryOptions {
	/** Whether the user turned usage data on, read on every entry. */
	enabled: () => boolean;
	/** The install's diagnostic id, read when a batch goes out. */
	id: () => string;
	/** The app's version. */
	app: string;
	/** Sends a batch, by beacon in the browser. */
	send: (batch: TelemetryBatch) => void;
	/** The current screen's name, for errors and vitals. */
	screen: () => string | undefined;
	/** A monotonic clock in milliseconds, `performance.now` in the browser. */
	now: () => number;
	/** Schedules a flush; the browser's `setTimeout`. */
	schedule?: (run: () => void, ms: number) => void;
}

/** A journey being timed; stopping twice keeps the first outcome. */
export interface Span {
	readonly journey: Journey;
	/** Ends the journey with `outcome` and any `attributes` learned on the way. */
	stop(outcome: Outcome, attributes?: Attributes): void;
	/** Ends the journey with the outcome `error` maps to. */
	fail(error: unknown): void;
}

/**
 * Collects journeys, events and vitals while the user has usage data on, and sends them in
 * batches. With it off nothing is queued, and turning it off drops what was waiting. Only catalog
 * names and values go in: never an address, a server's message or anything the user typed.
 *
 * Plain TypeScript with every browser API injected, so it runs in tests; `install.ts` wires it to
 * the page.
 */
export class Telemetry {
	readonly #options: TelemetryOptions;
	#queue: TelemetryEntry[] = [];
	#scheduled = false;
	/** Journeys started in one place and finished in another, such as the app start. */
	readonly #open = new Map<Journey, Span>();

	constructor(options: TelemetryOptions) {
		this.#options = options;
	}

	get enabled(): boolean {
		return this.#options.enabled();
	}

	/** Starts timing `journey` now, or from `startedAt` on the same clock as `now`. */
	start(journey: Journey, attributes: Attributes = {}, startedAt?: number): Span {
		const started = startedAt ?? this.#options.now();
		let stopped = false;
		const span: Span = {
			journey,
			stop: (outcome, more = {}) => {
				if (stopped) return;
				stopped = true;
				const ms = Math.max(0, Math.round(this.#options.now() - started));
				this.#push({
					type: 'journey',
					name: journey,
					ms,
					attributes: clean({ ...attributes, ...more, outcome })
				});
			},
			fail: (error) => span.stop(outcomeOf(error))
		};
		return span;
	}

	/** Times `run` as `journey`: ok when it resolves, the error's outcome when it throws (rethrown). */
	async trace<T>(journey: Journey, run: () => Promise<T>, attributes: Attributes = {}): Promise<T> {
		const span = this.start(journey, attributes);
		try {
			const value = await run();
			span.stop('ok');
			return value;
		} catch (error) {
			span.fail(error);
			throw error;
		}
	}

	/** Starts `journey` unless it is already open, to be ended by {@link finish}. */
	begin(journey: Journey, attributes: Attributes = {}, startedAt?: number): void {
		if (!this.#open.has(journey))
			this.#open.set(journey, this.start(journey, attributes, startedAt));
	}

	/** Whether {@link begin} opened `journey` and nothing finished it yet. */
	isOpen(journey: Journey): boolean {
		return this.#open.has(journey);
	}

	/** Ends the open `journey`, if any. */
	finish(journey: Journey, outcome: Outcome, attributes?: Attributes): void {
		const span = this.#open.get(journey);
		if (span === undefined) return;
		this.#open.delete(journey);
		span.stop(outcome, attributes);
	}

	/** Records an event with its attributes. */
	event(name: TelemetryEvent, attributes: Attributes, stack?: string): void {
		this.#push({
			type: 'event',
			name,
			attributes: clean(attributes),
			...(stack === undefined ? {} : { stack })
		});
	}

	/** A screen was opened. */
	screen(screen: string): void {
		this.event('screen_view', { screen });
	}

	/** An error the app caught, at `where` (a screen's or feature's fixed name). */
	handled(error: DataError, where = this.#options.screen()): void {
		this.event('handled_error', {
			outcome: error.kind,
			service: serviceOf(error),
			...(where === undefined ? {} : { screen: where })
		});
	}

	/** A Web Vital measured on the current screen. */
	vital(name: Vital, value: number): void {
		const screen = this.#options.screen();
		this.#push({
			type: 'vital',
			name,
			value: name === 'cls' ? Math.round(value * 1000) / 1000 : Math.round(value),
			attributes: screen === undefined ? {} : { screen }
		});
	}

	/** The current screen's name, for callers that report on its behalf. */
	get currentScreen(): string | undefined {
		return this.#options.screen();
	}

	/** Sends what is waiting, in batches of {@link MAX_ENTRIES}. */
	flush(): void {
		if (!this.enabled) {
			this.#queue = [];
			return;
		}
		while (this.#queue.length > 0) {
			const entries = this.#queue.splice(0, MAX_ENTRIES);
			try {
				this.#options.send({
					v: 1,
					id: this.#options.id(),
					platform: 'web',
					app: this.#options.app,
					entries
				});
			} catch {
				// Telemetry never fails the app; this batch is lost.
			}
		}
	}

	/** Drops what is waiting, as when the user turns usage data off. */
	clear(): void {
		this.#queue = [];
		this.#open.clear();
	}

	#push(entry: TelemetryEntry): void {
		if (!this.enabled) return;
		this.#queue.push(entry);
		if (this.#queue.length >= MAX_ENTRIES) {
			this.flush();
		} else if (!this.#scheduled && this.#options.schedule !== undefined) {
			this.#scheduled = true;
			// One timer at a time: a full batch sent early leaves it pending, and it then finds less.
			this.#options.schedule(() => {
				this.#scheduled = false;
				this.flush();
			}, FLUSH_DELAY_MS);
		}
	}
}

/** `attributes` without the keys left undefined. */
function clean(attributes: Attributes): Record<string, string> {
	const out: Record<string, string> = {};
	for (const [key, value] of Object.entries(attributes)) {
		if (typeof value === 'string') out[key] = value;
	}
	return out;
}
