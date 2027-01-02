// What the page saw of its user, for a failure's report: presses, gestures, focus, and when it was shown or left (setup.ts).
import { now } from './errorLog.ts';

/**
 * The last finger gestures as the page saw them, from its start: when the finger came down, how often it
 * moved, when it was lifted or cancelled, and whether anything scrolled meanwhile. For a swipe Chrome lost
 * (devices/android/firstSwipe.ts).
 */
export function gestures() {
	type G = NonNullable<typeof window.__ciGestures>[number];
	const log: G[] = (window.__ciGestures = []);
	let current: G | undefined;
	const open = () => current && current.cancel === undefined && current.up === undefined;
	const options = { capture: true, passive: true };
	addEventListener(
		'pointerdown',
		(event) => {
			if (event.pointerType === 'mouse' || !event.isPrimary) return;
			current = { down: now(), moves: 0, scrolled: false };
			log.push(current);
			if (log.length > 5) log.shift();
		},
		options
	);
	addEventListener('pointermove', () => open() && current!.moves++, options);
	addEventListener('pointercancel', () => open() && (current!.cancel = now()), options);
	addEventListener('pointerup', () => open() && (current!.up = now()), options);
	addEventListener('scroll', () => open() && (current!.scrolled = true), options);
}

/** Whether the browser loaded this document or gave it back as it was left, and when, for a page that stays blank. */
export function comings() {
	const log: string[] = (window.__ciShown = []);
	const add = (what: string) => {
		log.push(`${now()} ms ${what}`);
		if (log.length > 20) log.shift();
	};
	addEventListener('pageshow', (event) => add(event.persisted ? 'given back as it was left' : 'loaded'));
	addEventListener('pagehide', () => add('left'));
}

/** The last presses and where the focus went, for a press that did nothing. */
export function inputs() {
	const log: NonNullable<Window['__ciInputs']> = (window.__ciInputs = []);
	const types = [
		'pointerdown',
		'pointerup',
		'pointercancel',
		'mousedown',
		'mouseup',
		'click',
		'keydown',
		'change',
		'focusin',
		'focusout',
		'cancel',
		'close',
		'scroll',
		'resize',
		// The app's notice of either moves the page (a simulator said so of a busy Mac, CI run 52810014436).
		'offline',
		'online'
	];
	for (const type of types)
		addEventListener(
			type,
			(event: Event) => {
				// The suite's own listener never throws into the page's errors. Firefox 162 reported
				// `Permission denied to access property "target"` as the page's exception while a page
				// was left loading (CI run 50965071702); a denied `event.target` here would be one such
				// (the report kept no stack to say whose code it was).
				try {
					const e = event.target instanceof Element ? event.target : undefined;
					const label = (e?.getAttribute('aria-label') ?? e?.textContent ?? '').trim().slice(0, 24);
					const inLabel = !!e?.closest('label') && e.tagName !== 'LABEL';
					const named = e?.getAttribute('name') ? `[${e.getAttribute('name')}=${e.getAttribute('value')}]` : '';
					const what = e ? `${e.tagName}${named}${inLabel ? ' in a label' : ''} ${label}` : '';
					const at =
						event instanceof MouseEvent ? ` at ${Math.round(event.clientX)},${Math.round(event.clientY)}` : '';
					// Named keys only (Tab, Escape, Enter): what is typed stays out of the log.
					const key = event instanceof KeyboardEvent && event.key.length > 1 ? ' ' + event.key : '';
					log.push({
						told: `${now()} ${type}${key} ${what}${at} (${innerHeight} high, scrolled ${Math.round(scrollY)})`,
						raises: type === 'focusin' && e?.tagName === 'INPUT' && !named && !inLabel && !label
					});
					if (log.length > 60) log.shift();
				} catch {
					// An event the page may not read: left out of the log.
				}
			},
			{ capture: true, passive: true }
		);
}
