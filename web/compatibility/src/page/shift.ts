// Layout shift, measured as Chrome's own metric (CLS: the largest burst of unexpected shifts). Only
// public APIs: web-vitals' `onCLS` says when the page can be measured (after the first paint, while
// shifts are observed), and the browser's own `layout-shift` entries are added up by the published
// session-window rule (`sessions` below). web-vitals' metric is not enough for a scoped value: its
// `entries` hold only the largest burst so far, so shifts after a reset that make a smaller burst
// would never be seen. Only Chromium reports layout shifts: elsewhere nothing is measured.
//
// Nothing starts on import. The first call starts measuring; shifts from before it are not lost, the
// browser keeps them (buffered entries), so asking late still counts the document from its start.
import { onCLS } from 'web-vitals/onCLS.js';
import { describe } from './dom.ts';

/** A `layout-shift` performance entry, as the Layout Instability API gives it. */
interface Shift extends PerformanceEntry {
	value: number;
	hadRecentInput: boolean;
	sources: { node: Node | null }[];
}

let started = false;
/** Whether web-vitals has reported: the page painted and its shifts are observed. */
let reported = false;
const entries: Shift[] = [];
/** Shifts before this time (ms since the document started) are not counted. */
let since = 0;

const supported = () =>
	typeof PerformanceObserver !== 'undefined' &&
	(PerformanceObserver.supportedEntryTypes ?? []).includes('layout-shift');

function start() {
	if (started || !supported()) return;
	started = true;
	onCLS(() => (reported = true), { reportAllChanges: true });
	new PerformanceObserver((list) => {
		for (const entry of list.getEntries()) entries.push(entry as Shift);
	}).observe({ type: 'layout-shift', buffered: true });
}

/**
 * The largest session window of shifts, by the rule CLS is defined with (web.dev/articles/cls): shifts
 * just after input do not count; a shift less than 1 s after the previous one and less than 5 s after
 * the window's first joins that window, otherwise it starts a new one; the value is the largest window.
 */
export function sessions(shifts: readonly Shift[]): { value: number; burst: Shift[] } {
	let best = { value: 0, burst: [] as Shift[] };
	let value = 0;
	let burst: Shift[] = [];
	for (const shift of shifts) {
		if (shift.hadRecentInput) continue;
		const first = burst[0];
		const last = burst[burst.length - 1];
		if (first && last && shift.startTime - last.startTime < 1000 && shift.startTime - first.startTime < 5000) {
			value += shift.value;
			burst.push(shift);
		} else {
			value = shift.value;
			burst = [shift];
		}
		if (value > best.value) best = { value, burst: [...burst] };
	}
	return best;
}

/**
 * Counts only the shifts from now on, so that what the suite itself did before (a resize, a scroll)
 * is left out. Starts measuring if it had not started. Returns the time counted from.
 */
export function layoutShiftReset(): number {
	start();
	since = performance.now();
	return since;
}

/** How long before `at` the last font file had come, in ms; null if none had. Late ones redraw the text. */
function fontBefore(at: number) {
	const come = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
		.filter((e) => /\.woff2?(\?|$)/.test(e.name) && e.responseEnd > 0 && e.responseEnd <= at)
		.map((e) => e.responseEnd);
	return come.length ? Math.round(at - Math.max(...come)) : null;
}

/**
 * The CLS of the shifts since `since` (ms since the document started), or since the last
 * `layoutShiftReset`, or of the whole document (`since: 0`). `measured` is false until web-vitals has
 * reported (first paint) and always where the browser reports no shifts: a value of 0 then means
 * nothing. `largest` names the element that moved most in the burst that set the value, `at` when, and `font` how
 * long before it the last font file had come.
 */
export function layoutShift(options: { since?: number } = {}) {
	start();
	const from = options.since ?? since;
	const { value, burst } = sessions(entries.filter((entry) => entry.startTime >= from));
	const largest = burst.reduce<Shift | undefined>((a, b) => (a && a.value >= b.value ? a : b), undefined);
	const node = largest?.sources.find((s) => s.node instanceof Element)?.node;
	return {
		supported: supported(),
		measured: supported() && reported,
		value,
		since: from,
		shifts: burst.length,
		largest: node instanceof Element ? describe(node) : null,
		at: largest ? Math.round(largest.startTime) : null,
		font: largest ? fontBefore(largest.startTime) : null
	};
}
