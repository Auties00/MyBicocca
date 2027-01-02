/*
 * On iOS 15.5 Safari gave a tap no click when the scanner's message on the camera, which has a button,
 * came up with the finger down; presumably it takes such a tap for pointing. What comes by itself, not
 * by the tap, waits here for the tap to be over.
 */

/** From the lift to its click: a click may be held back for a second tap. */
const CLICK_MS = 400;
/** A finger that rests, or whose lift was never told, is not waited for longer. */
const REST_MS = 1000;

export interface TapWatch {
	/** Whether a press is down or waits for its click: from its click on, nothing can be put under it. */
	readonly pressing: boolean;
	/** Settles at once, or when the tap under way has had its click. */
	over(): Promise<void>;
	/** Stops watching and lets go whoever waits. */
	release(): void;
}

/** A finger's taps, and with `mouse` its clicks and a pen's as well. */
export function watchTaps(element: EventTarget, { mouse = false } = {}): TapWatch {
	let underWay = false;
	let answered = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let waiting: (() => void)[] = [];

	const end = () => {
		clearTimeout(timer);
		underWay = false;
		const runs = waiting;
		waiting = [];
		for (const run of runs) run();
	};
	const endIn = (ms: number) => {
		clearTimeout(timer);
		timer = setTimeout(end, ms);
	};
	const down = (event: Event) => {
		if (!mouse && (event as PointerEvent).pointerType !== 'touch') return;
		underWay = true;
		answered = false;
		endIn(REST_MS);
	};
	const up = () => {
		if (underWay) endIn(CLICK_MS);
	};
	/* After whatever else answers the same event. */
	const done = () => {
		answered = true;
		if (underWay) endIn(0);
	};

	const listeners = { pointerdown: down, pointerup: up, pointercancel: done, click: done };
	const early = { capture: true };
	for (const [type, run] of Object.entries(listeners)) element.addEventListener(type, run, early);
	return {
		get pressing() {
			return underWay && !answered;
		},
		over: () => (underWay ? new Promise((resolve) => waiting.push(resolve)) : Promise.resolve()),
		release() {
			for (const [type, run] of Object.entries(listeners))
				element.removeEventListener(type, run, early);
			end();
		}
	};
}
