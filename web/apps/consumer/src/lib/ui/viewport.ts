import { isTypingTarget } from './platform.ts';

export interface ViewportMetricsInput {
	/** Height (in layout viewport CSS px) of a `position: fixed; inset: 0` box. */
	fixedHeight: number;
	/** Current `visualViewport.height` in CSS px. */
	vvHeight: number;
	/** Current `visualViewport.offsetTop` in CSS px. */
	vvOffsetTop: number;
	/** How much the page is pinch-zoomed (`pinchScale`; 1 when it is not). */
	vvScale: number;
	/** How much Safari zooms the page itself (`pageZoom`; 1 where it does not say). */
	pageZoom?: number;
}

export interface ViewportMetrics {
	/** Top offset (px) when the visual viewport is shifted below the layout top edge. */
	vvTop: number;
	/** Total bottom occlusion (px) below the visible viewport (bottom browser chrome and/or keyboard). */
	vvBottom: number;
	/** Visible viewport height (px), as it is without the pinch zoom. */
	vvHeight: number;
	/** Bottom occlusion (px) from browser toolbars only (excludes tall virtual keyboards). */
	chromeBottom: number;
	/** Whether a software keyboard is currently occluding the bottom viewport. */
	keyboardOpen: boolean;
}

/** Above this scale the page is pinch-zoomed: fixed surfaces are left where the layout puts them. */
export const PINCH_ZOOM_SCALE = 1.02;

/**
 * How much the page is zoomed with two fingers, 1 if it is not. `visualViewport.scale` alone does not
 * tell: Safari 18.6 counts its own page zoom in it (3 at 300 %), which lays the page out anew and
 * leaves nothing out of sight. Zoomed with fingers, the visible part is narrower than the page is laid
 * out, by as much as it is zoomed.
 */
export function pinchScale(): number {
	const vv = window.visualViewport;
	if (!vv || vv.scale <= PINCH_ZOOM_SCALE || vv.width <= 0) return 1;
	const zoom = document.documentElement.clientWidth / vv.width;
	return zoom > PINCH_ZOOM_SCALE ? zoom : 1;
}

/** Firefox on Android goes no smaller, whatever scale a page asks for. */
const LEAST_SCALE = 0.25;

/**
 * `pinchScale`, and beside it the zoom of a page fitted to a screen under 320 px (app.html). That one
 * rests at a scale under 1, and Firefox, enlarging it for a field to type in, may stay under 1 too
 * (0.45 to 0.69 on Android 10). For what follows the visible part by itself (Dialog): the room of the
 * keyboard, which the rest of the app goes by, is told as if there were no zoom.
 */
export function zoomOverFit(): number {
	const pinch = pinchScale();
	const vv = window.visualViewport;
	if (pinch > 1 || !vv || vv.width <= 0) return pinch;
	const zoom = document.documentElement.clientWidth / vv.width;
	if (zoom <= PINCH_ZOOM_SCALE) return 1;
	const content = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')?.content ?? '';
	const resting = Math.max(LEAST_SCALE, Number(/initial-scale=([\d.]+)/.exec(content)?.[1]) || 1);
	return vv.scale > PINCH_ZOOM_SCALE * resting ? zoom : 1;
}

/** Less than this out of sight at the sides is a scrollbar or a rounding, not a wider page. */
const LEAST_ASIDE_PX = 40;

/**
 * How much of the page's width is out of sight on its left and on its right in a page laid out wider
 * than the screen and not enlarged (`--vv-left`, `--vv-right`). Firefox asks for the desktop site on a tablet: 980 px, of which an
 * upright one shows 600, and what stood in the middle of the page was cut off by the screen's edge.
 * None in a page enlarged with two fingers or for a field: there the rest is a pan away, or the dialog
 * follows by itself (Dialog).
 */
export function outOfSight(): { left: number; right: number } {
	const vv = window.visualViewport;
	const aside = vv ? document.documentElement.clientWidth - vv.width : 0;
	if (!vv || vv.width <= 0 || aside < LEAST_ASIDE_PX || zoomOverFit() > 1)
		return { left: 0, right: 0 };
	const left = Math.min(aside, Math.max(0, Math.round(vv.offsetLeft)));
	return { left, right: Math.round(aside - left) };
}

/**
 * How much Safari zooms the page itself, 1 where it does not count that in `visualViewport.scale`
 * (every other browser): a pixel of the page is then this many of the screen.
 */
export function pageZoom(): number {
	return Math.max(1, (window.visualViewport?.scale ?? 1) / pinchScale());
}

const PINCHED = 'data-pinched';

/** Firefox on Android, for the styles. */
const FIREFOX_ON_ANDROID = 'data-firefox-android';

/** Whether part of the page's width is out of sight: enlarged, or laid out wider than the screen. */
function partAside(): boolean {
	const vv = window.visualViewport;
	if (!vv || vv.width <= 0) return false;
	return pinchScale() > 1 || document.documentElement.clientWidth - vv.width >= LEAST_ASIDE_PX;
}

/**
 * Whether two fingers have enlarged the page, or the browser shows only a part of its width by itself:
 * Firefox does with its desktop site, on an upright tablet, and on an unfolded foldable after a field was
 * typed in (the calendar held the finger there, and the side bar stayed out of reach). One finger then
 * moves over the page, any way, and no gesture of the app may take that: a swipe that changed the month
 * left half of it out of reach. What listens to a finger asks here as it comes down, and the styles leave
 * it to the browser (`--touch-swipe`, base.css). The mark is set as the visual viewport changes (`look`),
 * a frame after the browser tells of it: a finger that comes down before is asked of the viewport itself.
 */
export const pinched = (): boolean => document.documentElement.hasAttribute(PINCHED) || partAside();

/**
 * Whether a finger drawn down moves the page itself: one enlarged with two fingers, or one shown only in
 * part (`pinched`) and not from its top. From its top there is nothing above to come to, and a pull
 * still refreshes: an upright tablet's pages have no button for it.
 */
export const movesDown = (): boolean =>
	pinchScale() > 1 || (pinched() && (window.visualViewport?.offsetTop ?? 0) > 1);

/**
 * Whether Firefox still gives the part it showed before a turn, or before the keyboard came: none is wider
 * than the window, nor higher by more than a bar that is folding away.
 */
const saysOldPart = (vv: VisualViewport): boolean =>
	isGecko() &&
	(vv.width > window.innerWidth + LEAST_ASIDE_PX ||
		vv.height > window.innerHeight + KEYBOARD_OCCLUSION_THRESHOLD_PX);

/** The part of the page on screen, by the names `visualViewport` has for it. */
export type VisiblePart = Pick<VisualViewport, 'height' | 'offsetTop' | 'pageTop'>;

/**
 * The part of the page on screen, as `visualViewport` tells it, but for one case it gets wrong: in a
 * page Safari 26.5 zooms to 300 % it says 113 px of the 215 there are while Safari's bar is out, and
 * the tab bar, lifted by the difference, stood over the top bar. Without a keyboard it is the
 * window's height at any page zoom (18.6 agrees), which a pinch makes smaller by itself; a field being
 * filled in has a keyboard, which only `visualViewport` knows of. A list to choose from has none, and
 * keeps the focus once chosen from.
 *
 * Nor is it believed where it is larger than the window: Firefox 115 on an Android tablet, turned
 * upright with its bar folded away, goes on saying what it said on its side (1109x631 of a window of
 * 693x1047) until its bar comes back, as it does when a dialog opens. The height missing below counted as
 * a keyboard's. A keyboard makes the window itself smaller there (693x755), on its side too (1109x303, the
 * part still 631 high), where it was not noticed.
 */
export function visiblePart(): VisiblePart {
	const vv = window.visualViewport;
	const { innerHeight: height, scrollY } = window;
	if (!vv) return { height, offsetTop: 0, pageTop: scrollY };
	// What is fixed keeps the height it has with the bar out then: 998 of the window's 1047.
	if (saysOldPart(vv))
		return {
			height: Math.min(height, document.documentElement.clientHeight),
			offsetTop: 0,
			pageTop: scrollY
		};
	const active = document.activeElement;
	const typing = isTypingTarget(active) && active?.localName !== 'select';
	if (typing || pageZoom() <= PINCH_ZOOM_SCALE) return vv;
	const { offsetTop, pageTop } = pinchScale() > 1 ? vv : { offsetTop: 0, pageTop: scrollY };
	return { height, offsetTop, pageTop };
}

/**
 * How far Safari 26.5 has moved all that is fixed up with the page, in a page it zooms and says too
 * little of (`visiblePart`): by the scrolling, up to the height it leaves out. It draws none of it
 * below its own foot, so a sheet as tall as the window had its close button above the screen.
 */
function movedUp(): number {
	const vv = window.visualViewport;
	if (!vv || saysOldPart(vv) || pinchScale() > 1 || visiblePart() === vv) return 0;
	return Math.max(0, Math.min(vv.offsetTop, window.innerHeight - vv.height));
}

/** The height a sheet or a dialog has on screen: `--vv-height`, but for a pinch. */
export const shownHeight = (): number => visiblePart().height - movedUp();

/**
 * Threshold separating mobile browser bottom toolbars (~44-110px) from virtual keyboards (~240px+), in
 * pixels of the screen: in a page zoomed to 300 % a keyboard hides 83 of the page's.
 */
export const KEYBOARD_OCCLUSION_THRESHOLD_PX = 140;

/**
 * Pure calculation of dynamic mobile viewport occlusion from a `position: fixed; inset: 0` probe
 * and `window.visualViewport`. Handles rearrangeable top/bottom browser chrome (Safari, Chrome,
 * Firefox) and virtual keyboards without double-counting when the browser already shrinks `fixed`.
 */
export function computeViewportMetrics(input: ViewportMetricsInput): ViewportMetrics {
	// The visible height as it is, however small (a phone on its side with its keyboard up leaves 83
	// pixels): a floor would size what fills it (a tiny dialog) past the bottom of the screen. Never
	// 0 px (0.3 would round to it), and a viewport with no height yet (not laid out) is given 100.
	const heightOf = (height: number) => (height > 0 ? Math.max(1, Math.round(height)) : 100);
	const vvHeight = heightOf(input.vvHeight);
	// While pinch-zoomed, avoid shifting fixed surfaces unpredictably. The browser gives the part of the
	// page on screen, smaller the closer the zoom: what fills the height keeps the size it had, and the
	// rest is a pan away. A keyboard still counts: it takes its share of the screen at any zoom.
	if (input.vvScale > PINCH_ZOOM_SCALE) {
		const unzoomed = heightOf(input.vvHeight * input.vvScale);
		return { vvTop: 0, vvBottom: 0, vvHeight: unzoomed, chromeBottom: 0, keyboardOpen: false };
	}
	const vvTop = Math.max(0, Math.round(input.vvOffsetTop));
	const visibleBottom = input.vvOffsetTop + input.vvHeight;
	const vvBottom = Math.max(0, Math.round(input.fixedHeight - visibleBottom));
	// By all the height that is missing, not only below: Safari moves the page up for a field, and what
	// is left below may be no more than a toolbar's (59 px on iOS 26.5, where the tab bar, lifted by as
	// much, covered the button under the field).
	const hidden = (input.fixedHeight - input.vvHeight) * (input.pageZoom ?? 1);
	const keyboardOpen = hidden > KEYBOARD_OCCLUSION_THRESHOLD_PX;
	const chromeBottom = keyboardOpen ? 0 : vvBottom;
	return { vvTop, vvBottom, vvHeight, chromeBottom, keyboardOpen };
}

/**
 * Computes any additional bottom occlusion specific to a top-layer `<dialog>` bottom sheet
 * (compensates for WebKit top-layer bugs where `<dialog>` anchors to `100lvh` behind Safari's
 * bottom toolbar even when normal `position: fixed` elements shrink).
 */
export function computeDialogBottomOcclusion(params: {
	rectBottom: number;
	appliedBottomOffset: number;
	vvOffsetTop: number;
	vvHeight: number;
	vvScale: number;
}): number {
	if (params.vvScale > PINCH_ZOOM_SCALE) return 0;
	const rawBottom = params.rectBottom + params.appliedBottomOffset;
	const visibleBottom = params.vvOffsetTop + params.vvHeight;
	return Math.max(0, Math.round(rawBottom - visibleBottom));
}

/** How long after a field was left its keyboard may still be going. */
const KEYBOARD_SETTLES_MS = 1200;

let probeEl: HTMLDivElement | null = null;
let probeSized: ResizeObserver | undefined;
let rafId: number | undefined;
let lastKey = '';
const listeners = new Set<() => void>();

/**
 * Calls `listener` each time the tracking installed by `trackViewportMetrics` looks at the visual
 * viewport again, whether or not its variables changed (a pan while zoomed changes none). For what
 * depends on the visible area beyond those variables, without listening to the viewport again.
 */
export function onViewportChange(listener: () => void): () => void {
	listeners.add(listener);
	return () => void listeners.delete(listener);
}

/** Syncs the variables, then tells the listeners. */
function look(): void {
	document.documentElement.toggleAttribute(PINCHED, partAside());
	syncViewportMetrics();
	for (const listener of listeners) listener();
}

function ensureProbe(): HTMLDivElement | null {
	if (typeof document === 'undefined' || !document.body) return null;
	if (!probeEl || !probeEl.isConnected) {
		probeEl = document.createElement('div');
		probeEl.setAttribute('aria-hidden', 'true');
		probeEl.style.cssText =
			'position:fixed;inset:0;pointer-events:none;visibility:hidden;z-index:-1;contain:strict;';
		document.body.appendChild(probeEl);
		probeSized?.observe(probeEl);
	}
	return probeEl;
}

/**
 * How high the window is for what is fixed in it. `innerHeight` may say less: 481 for 494 px in Firefox 128
 * on a phone with its bar folded away (Android 13, run 52935843655).
 */
export const windowHeight = (): number =>
	ensureProbe()?.getBoundingClientRect().height || window.innerHeight;

/** Only Firefox names no vendor. */
const isGecko = (): boolean => navigator.vendor === '';

/**
 * Where the visible part starts, for what is fixed. Firefox on Android tells -68 of a page scrolled to its
 * end while its toolbar takes 68 px, and draws what is fixed where the window is: taken as told, the tab
 * bar was lifted by as much over the page's last row (Firefox 162, Android 10, CI run 52150353281). Of the
 * others it is taken as they tell it: an iPhone too can leave a page above its start (pageStart.ts), and
 * where the bars stand there is not measured.
 */
const fixedTop = (told: number): number => (isGecko() ? Math.max(0, told) : told);

/** Synchronously updates root CSS viewport inset variables (`--vv-top`, `--vv-bottom`, `--chrome-bottom`, `--vv-height`, `--vv-page-height`, `--fixed-height`). */
export function syncViewportMetrics(): void {
	if (typeof window === 'undefined' || typeof document === 'undefined') return;
	const visible = visiblePart();
	const up = movedUp();
	const probe = ensureProbe();
	const fixedHeight = probe ? probe.getBoundingClientRect().height : window.innerHeight;
	const metrics = computeViewportMetrics({
		fixedHeight: fixedHeight > 0 ? fixedHeight : window.innerHeight,
		vvHeight: shownHeight(),
		vvOffsetTop: fixedTop(visible.offsetTop + up),
		vvScale: pinchScale(),
		pageZoom: pageZoom()
	});

	// Of what stands in the page, and moves with it, all is drawn.
	const pageHeight = up > 0 ? Math.round(visible.height) : metrics.vvHeight;

	const aside = outOfSight();
	const key = `${fixedHeight}:${aside.left}:${aside.right}:${metrics.vvTop}:${metrics.vvBottom}:${metrics.chromeBottom}:${metrics.vvHeight}:${pageHeight}`;
	if (key === lastKey) return;
	lastKey = key;

	const root = document.documentElement.style;
	root.setProperty('--vv-top', `${metrics.vvTop}px`);
	root.setProperty('--vv-bottom', `${metrics.vvBottom}px`);
	root.setProperty('--vv-left', `${aside.left}px`);
	root.setProperty('--vv-right', `${aside.right}px`);
	root.setProperty('--chrome-bottom', `${metrics.chromeBottom}px`);
	root.setProperty('--vv-height', `${metrics.vvHeight}px`);
	root.setProperty('--vv-page-height', `${pageHeight}px`);
	if (fixedHeight > 0) root.setProperty('--fixed-height', `${fixedHeight}px`);
	root.setProperty('--sheet-safe-bottom', metrics.vvBottom > 0 ? '0px' : 'var(--safe-bottom)');
}

function scheduleSync(): void {
	if (rafId !== undefined) return;
	rafId = requestAnimationFrame(() => {
		rafId = undefined;
		look();
	});
}

/**
 * Installs global viewport metric tracking (once in the root layout) so bottom sheets, tab bars,
 * FABs, toasts, and full-height views stay clear of Safari/Chrome rearrangeable toolbars and
 * mobile keyboards.
 */
export function trackViewportMetrics(): () => void {
	if (typeof window === 'undefined') return () => {};
	// Told by `window.orientation`, as in phoneTurned.ts: `pointer: coarse` held on neither tablet with Android 9
	// and 10 (CI run 53076882519).
	document.documentElement.toggleAttribute(
		FIREFOX_ON_ANDROID,
		isGecko() && typeof (window as { orientation?: number }).orientation === 'number'
	);
	// Firefox on iOS 27.2 lays the page out above the keyboard some time after the last event of the visible
	// part: 471 px of what is fixed were still thought to be 670, the keyboard counted twice, and a dialog
	// stood with its title and close button above the screen (CI run 52878852159). No event tells of it.
	probeSized = new ResizeObserver(scheduleSync);
	look();

	const vv = window.visualViewport;
	let settleTimer: ReturnType<typeof setTimeout> | undefined;
	const webkit = navigator.vendor.startsWith('Apple');
	const gecko = isGecko();
	let seen = '';
	/** Whether the visible area is another than it was when this was last asked. */
	const moved = () => {
		if (!vv) return false;
		const now = [vv.offsetLeft, vv.offsetTop, vv.width, vv.height].join();
		if (now === seen) return false;
		seen = now;
		return true;
	};
	// Firefox 136 gives the height 0.2 to 1.2 s before the event that tells of it: until then the bars
	// stand over a page thought to be 27 px high, or a dialog behind the keyboard. So the height is
	// looked at while there is a field to type in, which a keyboard may leave and come back to at any
	// time, and for a while after; and the event is given in the browser's place. Not in the others,
	// which tell in time: a height only passed through there could be taken for the last.
	const typing = () =>
		!!document.activeElement?.matches('input, textarea, [contenteditable], iframe');
	let settling: ReturnType<typeof setInterval> | undefined;
	const watchKeyboard = () => {
		clearInterval(settling);
		if (!gecko || !vv) return;
		moved();
		const until = Date.now() + KEYBOARD_SETTLES_MS;
		settling = setInterval(() => {
			if (moved()) vv.dispatchEvent(new Event('resize'));
			if (Date.now() >= until && !typing()) clearInterval(settling);
		}, 100);
	};
	const onFocusChange = () => {
		scheduleSync();
		clearTimeout(settleTimer);
		settleTimer = setTimeout(look, 180);
		watchKeyboard();
	};

	// Safari 15 turned with the keyboard up pans the page to the field without a viewport event: on
	// WebKit, while a field in an open dialog has the focus (the keyboard is up), a visible area that
	// moved unheard is followed all the same.
	let watch: ReturnType<typeof setInterval> | undefined;
	const poll = () => {
		if (moved()) look();
	};
	const isDialogField = (target: EventTarget | null) =>
		target instanceof HTMLElement &&
		target.matches('input, textarea, [contenteditable]') &&
		target.closest('dialog[open]') !== null;
	const stopWatching = () => {
		clearInterval(watch);
		watch = undefined;
	};
	const watchField = (event: FocusEvent) => {
		if (watch === undefined && isDialogField(event.target)) watch = setInterval(poll, 250);
	};
	const leaveField = (event: FocusEvent) => {
		if (!isDialogField(event.relatedTarget)) stopWatching();
	};
	if (webkit && vv) {
		window.addEventListener('focusin', watchField, true);
		window.addEventListener('focusout', leaveField, true);
	}

	vv?.addEventListener('resize', scheduleSync);
	vv?.addEventListener('scroll', scheduleSync);
	window.addEventListener('resize', scheduleSync);
	window.addEventListener('orientationchange', onFocusChange);
	window.addEventListener('focusin', onFocusChange, true);
	window.addEventListener('focusout', onFocusChange, true);

	return () => {
		if (rafId !== undefined) {
			cancelAnimationFrame(rafId);
			rafId = undefined;
		}
		clearTimeout(settleTimer);
		clearInterval(settling);
		stopWatching();
		window.removeEventListener('focusin', watchField, true);
		window.removeEventListener('focusout', leaveField, true);
		vv?.removeEventListener('resize', scheduleSync);
		vv?.removeEventListener('scroll', scheduleSync);
		window.removeEventListener('resize', scheduleSync);
		window.removeEventListener('orientationchange', onFocusChange);
		window.removeEventListener('focusin', onFocusChange, true);
		window.removeEventListener('focusout', onFocusChange, true);
		probeSized?.disconnect();
		probeSized = undefined;
		probeEl?.remove();
		probeEl = null;
		lastKey = '';
		document.documentElement.removeAttribute(PINCHED);
	};
}
