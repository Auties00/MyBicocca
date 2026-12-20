// Layout shift, measured as Chrome's own metric (CLS: the largest burst of unexpected shifts) with
// web-vitals: its `onCLS` says when the page can be measured (after the first paint, while shifts are
// observed), and its session rule (web-vitals' LayoutShiftManager: shifts less than 1 s apart, a burst
// at most 5 s long, none just after input) adds the shifts up. Only Chromium reports layout shifts:
// elsewhere the result says it was not measured.
//
// Nothing starts on import. The first call starts measuring; shifts from before it are not lost, the
// browser keeps them (buffered entries), so asking late still counts the document from its start.
import { onCLS } from 'web-vitals/onCLS.js';
// Not among the package's exports; the class `onCLS` itself uses, so the sum is the same.
import { LayoutShiftManager } from '../../node_modules/web-vitals/dist/modules/lib/LayoutShiftManager.js';
import { describe } from './dom.ts';

let started = false;
/** Whether web-vitals has reported: the page painted and its shifts are observed. */
let reported = false;
const entries: LayoutShift[] = [];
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
		for (const entry of list.getEntries()) entries.push(entry as LayoutShift);
	}).observe({ type: 'layout-shift', buffered: true });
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

/**
 * The CLS of the shifts since `since` (ms since the document started), or since the last
 * `layoutShiftReset`, or of the whole document (`since: 0`). `measured` is false until web-vitals has
 * reported (first paint) and always where the browser reports no shifts: a value of 0 then means
 * nothing. `largest` names the element that moved most in the burst that set the value.
 */
export function layoutShift(options: { since?: number } = {}) {
	start();
	const from = options.since ?? since;
	const manager = new LayoutShiftManager();
	let value = 0;
	let burst: LayoutShift[] = [];
	for (const entry of entries) {
		if (entry.startTime < from) continue;
		manager._processEntry(entry);
		if (manager._sessionValue > value) {
			value = manager._sessionValue;
			burst = manager._sessionEntries;
		}
	}
	const largest = burst.reduce<LayoutShift | undefined>((a, b) => (a && a.value >= b.value ? a : b), undefined);
	const node = largest?.sources.find((s) => s.node instanceof Element)?.node;
	return {
		supported: supported(),
		measured: supported() && reported,
		value,
		since: from,
		shifts: burst.length,
		largest: node instanceof Element ? describe(node) : null,
		at: largest ? Math.round(largest.startTime) : null
	};
}
