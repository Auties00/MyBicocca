/*
 * An open menu closes as a press outside it ends, by the browser or by the polyfill. Firefox for
 * Android at times tells of a tap's end only after its click (up to 28 ms, Firefox 122): the menu that
 * click had opened closed again at once.
 */

/** An end not told by then is not waited for: no menu may stay shut for one that got lost. */
const LATE_MS = 300;

/** Whether a finger is down, as far as the page was told. */
let down = false;
let waiting: (() => void) | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let listening = false;

function runIn(ms: number) {
	clearTimeout(timer);
	timer = setTimeout(() => {
		down = false;
		const run = waiting;
		waiting = undefined;
		run?.();
	}, ms);
}

function finger(event: PointerEvent) {
	if (event.pointerType !== 'touch' || !event.isPrimary) return;
	down = event.type === 'pointerdown';
	// After whatever else answers the same event.
	if (!down && waiting) runIn(0);
}

/** To be called before the first press that `afterPress` is asked about. Once is enough. */
export function followPresses() {
	if (listening) return;
	listening = true;
	for (const type of ['pointerdown', 'pointerup', 'pointercancel'] as const)
		window.addEventListener(type, finger, true);
}

/**
 * Runs `run` at once, or after a finger's `click` as soon as that press has ended. Of several that
 * wait only the last runs.
 */
export function afterPress(click: MouseEvent, run: () => void) {
	// The keyboard and a screen reader click without a press.
	if (!down || click.detail === 0) {
		waiting = undefined;
		run();
		return;
	}
	waiting = run;
	runIn(LATE_MS);
}
