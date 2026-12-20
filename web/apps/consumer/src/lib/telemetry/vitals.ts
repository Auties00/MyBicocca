import type { Vital } from './catalog.ts';

/** Event entries shorter than this aren't interactions worth reporting (the browser's minimum is 16). */
const DURATION_THRESHOLD_MS = 40;

/** A layout shift entry, which TypeScript's DOM types don't describe. */
export interface ShiftEntry {
	value: number;
	startTime: number;
	hadRecentInput: boolean;
}

/** An event timing entry's parts INP needs. */
export interface InteractionEntry {
	interactionId?: number;
	duration: number;
}

/**
 * Cumulative Layout Shift as Chrome defines it: shifts not caused by input are grouped into
 * session windows (shifts less than a second apart, a window at most five seconds long), and the
 * largest window's total is the score.
 */
export class LayoutShifts {
	#value = 0;
	#window = 0;
	#first = 0;
	#last = 0;

	/** Counts a shift, unless the user's own input just caused it. */
	add(entry: ShiftEntry): void {
		if (entry.hadRecentInput) return;
		const joins =
			this.#window > 0 &&
			entry.startTime - this.#last < 1_000 &&
			entry.startTime - this.#first < 5_000;
		if (joins) {
			this.#window += entry.value;
		} else {
			this.#window = entry.value;
			this.#first = entry.startTime;
		}
		this.#last = entry.startTime;
		this.#value = Math.max(this.#value, this.#window);
	}

	/** The score so far: the largest window's total, 0 without shifts. */
	get value(): number {
		return this.#value;
	}
}

/** How many of the longest interactions {@link Interactions} keeps. */
const KEPT_INTERACTIONS = 10;

/**
 * Interaction to Next Paint, approximated as Chrome does: each interaction's longest event, and
 * of those the worst, skipping one per fifty interactions so a page used a lot isn't judged by a
 * single outlier (about the 98th percentile).
 */
export class Interactions {
	/** The longest interactions, longest first. */
	#longest: Array<{ id: number; duration: number }> = [];
	readonly #seen = new Set<number>();

	/** Counts an event entry towards its interaction; entries of no interaction are ignored. */
	add(entry: InteractionEntry): void {
		const id = entry.interactionId;
		if (id === undefined || id === 0) return;
		this.#seen.add(id);
		const known = this.#longest.find((item) => item.id === id);
		if (known !== undefined) {
			known.duration = Math.max(known.duration, entry.duration);
		} else {
			this.#longest.push({ id, duration: entry.duration });
		}
		this.#longest.sort((a, b) => b.duration - a.duration);
		this.#longest.length = Math.min(this.#longest.length, KEPT_INTERACTIONS);
	}

	/** The INP, or undefined before any interaction. */
	get value(): number | undefined {
		const index = Math.min(this.#longest.length - 1, Math.floor(this.#seen.size / 50));
		return this.#longest[index]?.duration;
	}
}

/** What {@link startVitals} needs from the page; the browser's in the app, fakes in tests. */
export interface VitalsTarget {
	/** Observes entries of `type`, buffered ones included; undefined where the browser can't. */
	observe(
		type: string,
		callback: (entries: PerformanceEntry[]) => void,
		options?: { durationThreshold?: number }
	): (() => void) | undefined;
	/** Calls `run` the first time the page is hidden. */
	onHidden(run: () => void): void;
	/** Calls `run` at the user's first input, after which the largest paint can't change. */
	onInput(run: () => void): void;
}

/**
 * Measures the Web Vitals with `PerformanceObserver` and reports each once: the first paint and
 * the server's response as soon as they are known, the largest paint, layout shifts and
 * interactions when the page is first hidden, as they can change until then.
 */
export function startVitals(
	report: (name: Vital, value: number) => void,
	target: VitalsTarget | undefined = browserTarget()
): void {
	if (target === undefined) return;

	const once = new Set<Vital>();
	const send = (name: Vital, value: number | undefined) => {
		if (value === undefined || !Number.isFinite(value) || value < 0 || once.has(name)) return;
		once.add(name);
		report(name, value);
	};

	target.observe('paint', (entries) => {
		const paint = entries.find((entry) => entry.name === 'first-contentful-paint');
		if (paint !== undefined) send('fcp', paint.startTime);
	});
	target.observe('navigation', (entries) => {
		const navigation = entries[0] as PerformanceNavigationTiming | undefined;
		if (navigation !== undefined && navigation.responseStart > 0)
			send('ttfb', navigation.responseStart);
	});

	let largest: number | undefined;
	const stopLargest = target.observe('largest-contentful-paint', (entries) => {
		const last = entries.at(-1);
		if (last !== undefined) largest = last.startTime;
	});
	target.onInput(() => stopLargest?.());

	const shifts = new LayoutShifts();
	const stopShifts = target.observe('layout-shift', (entries) => {
		for (const entry of entries) shifts.add(entry as unknown as ShiftEntry);
	});

	const interactions = new Interactions();
	const onEvents = (entries: PerformanceEntry[]) => {
		for (const entry of entries) interactions.add(entry as InteractionEntry);
	};
	const stopEvents = target.observe('event', onEvents, {
		durationThreshold: DURATION_THRESHOLD_MS
	});
	const stopFirstInput = target.observe('first-input', onEvents);

	let hidden = false;
	target.onHidden(() => {
		if (hidden) return;
		hidden = true;
		send('lcp', largest);
		if (stopShifts !== undefined) send('cls', shifts.value);
		send('inp', interactions.value);
		for (const stop of [stopLargest, stopShifts, stopEvents, stopFirstInput]) stop?.();
	});
}

/**
 * The browser's observers, or undefined where it has none. An entry type the browser doesn't list
 * in `supportedEntryTypes` (or a browser without that list) is not observed, as observing it would
 * throw or warn.
 */
export function browserTarget(): VitalsTarget | undefined {
	if (typeof PerformanceObserver === 'undefined' || typeof document === 'undefined')
		return undefined;
	const supported = PerformanceObserver.supportedEntryTypes ?? [];
	return {
		observe(type, callback, options = {}) {
			if (!supported.includes(type)) return undefined;
			try {
				const observer = new PerformanceObserver((list) => callback(list.getEntries()));
				observer.observe({ type, buffered: true, ...options } as PerformanceObserverInit);
				return () => observer.disconnect();
			} catch {
				return undefined;
			}
		},
		onHidden(run) {
			let done = false;
			const hidden = () => {
				if (done || document.visibilityState !== 'hidden') return;
				done = true;
				run();
			};
			document.addEventListener('visibilitychange', hidden);
			window.addEventListener('pagehide', () => {
				if (done) return;
				done = true;
				run();
			});
		},
		onInput(run) {
			const options = { once: true, capture: true };
			addEventListener('keydown', run, options);
			addEventListener('pointerdown', run, options);
		}
	};
}
