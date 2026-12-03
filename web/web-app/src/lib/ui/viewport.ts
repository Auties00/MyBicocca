export interface ViewportMetricsInput {
	/** Height (in layout viewport CSS px) of a `position: fixed; inset: 0` box. */
	fixedHeight: number;
	/** Current `visualViewport.height` in CSS px. */
	vvHeight: number;
	/** Current `visualViewport.offsetTop` in CSS px. */
	vvOffsetTop: number;
	/** Current `visualViewport.scale` (1 when not pinch-zoomed). */
	vvScale: number;
}

export interface ViewportMetrics {
	/** Top offset (px) when the visual viewport is shifted below the layout top edge. */
	vvTop: number;
	/** Total bottom occlusion (px) below the visible viewport (bottom browser chrome and/or keyboard). */
	vvBottom: number;
	/** Visible viewport height (px). */
	vvHeight: number;
	/** Bottom occlusion (px) from browser toolbars only (excludes tall virtual keyboards). */
	chromeBottom: number;
	/** Whether a software keyboard is currently occluding the bottom viewport. */
	keyboardOpen: boolean;
}

/** Threshold separating mobile browser bottom toolbars (~44-110px) from virtual keyboards (~240px+). */
export const KEYBOARD_OCCLUSION_THRESHOLD_PX = 140;

/**
 * Pure calculation of dynamic mobile viewport occlusion from a `position: fixed; inset: 0` probe
 * and `window.visualViewport`. Handles rearrangeable top/bottom browser chrome (Safari, Chrome,
 * Firefox) and virtual keyboards without double-counting when the browser already shrinks `fixed`.
 */
export function computeViewportMetrics(input: ViewportMetricsInput): ViewportMetrics {
	const vvHeight = Math.max(100, Math.round(input.vvHeight));
	// While pinch-zoomed, avoid shifting fixed surfaces unpredictably.
	if (input.vvScale > 1.02) {
		return { vvTop: 0, vvBottom: 0, vvHeight, chromeBottom: 0, keyboardOpen: false };
	}
	const vvTop = Math.max(0, Math.round(input.vvOffsetTop));
	const visibleBottom = input.vvOffsetTop + input.vvHeight;
	const vvBottom = Math.max(0, Math.round(input.fixedHeight - visibleBottom));
	const keyboardOpen = vvBottom > KEYBOARD_OCCLUSION_THRESHOLD_PX;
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
	if (params.vvScale > 1.02) return 0;
	const rawBottom = params.rectBottom + params.appliedBottomOffset;
	const visibleBottom = params.vvOffsetTop + params.vvHeight;
	return Math.max(0, Math.round(rawBottom - visibleBottom));
}

let probeEl: HTMLDivElement | null = null;
let rafId: number | undefined;
let lastKey = '';

function ensureProbe(): HTMLDivElement | null {
	if (typeof document === 'undefined' || !document.body) return null;
	if (!probeEl || !probeEl.isConnected) {
		probeEl = document.createElement('div');
		probeEl.setAttribute('aria-hidden', 'true');
		probeEl.style.cssText =
			'position:fixed;inset:0;pointer-events:none;visibility:hidden;z-index:-1;contain:strict;';
		document.body.appendChild(probeEl);
	}
	return probeEl;
}

/** Synchronously updates root CSS viewport inset variables (`--vv-top`, `--vv-bottom`, `--chrome-bottom`, `--vv-height`). */
export function syncViewportMetrics(): void {
	if (typeof window === 'undefined' || typeof document === 'undefined') return;
	const vv = window.visualViewport;
	const probe = ensureProbe();
	const fixedHeight = probe ? probe.getBoundingClientRect().height : window.innerHeight;
	const metrics = computeViewportMetrics({
		fixedHeight: fixedHeight > 0 ? fixedHeight : window.innerHeight,
		vvHeight: vv ? vv.height : window.innerHeight,
		vvOffsetTop: vv ? vv.offsetTop : 0,
		vvScale: vv ? vv.scale : 1
	});

	const key = `${metrics.vvTop}:${metrics.vvBottom}:${metrics.chromeBottom}:${metrics.vvHeight}`;
	if (key === lastKey) return;
	lastKey = key;

	const root = document.documentElement.style;
	root.setProperty('--vv-top', `${metrics.vvTop}px`);
	root.setProperty('--vv-bottom', `${metrics.vvBottom}px`);
	root.setProperty('--chrome-bottom', `${metrics.chromeBottom}px`);
	root.setProperty('--vv-height', `${metrics.vvHeight}px`);
	root.setProperty(
		'--sheet-safe-bottom',
		metrics.vvBottom > 0 ? '0px' : 'env(safe-area-inset-bottom, 0px)'
	);
}

function scheduleSync(): void {
	if (rafId !== undefined) return;
	rafId = requestAnimationFrame(() => {
		rafId = undefined;
		syncViewportMetrics();
	});
}

/**
 * Installs global viewport metric tracking (once in the root layout) so bottom sheets, tab bars,
 * FABs, toasts, and full-height views stay clear of Safari/Chrome rearrangeable toolbars and
 * mobile keyboards.
 */
export function trackViewportMetrics(): () => void {
	if (typeof window === 'undefined') return () => {};
	syncViewportMetrics();

	const vv = window.visualViewport;
	let settleTimer: ReturnType<typeof setTimeout> | undefined;
	const onFocusChange = () => {
		scheduleSync();
		clearTimeout(settleTimer);
		settleTimer = setTimeout(syncViewportMetrics, 180);
	};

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
		vv?.removeEventListener('resize', scheduleSync);
		vv?.removeEventListener('scroll', scheduleSync);
		window.removeEventListener('resize', scheduleSync);
		window.removeEventListener('orientationchange', onFocusChange);
		window.removeEventListener('focusin', onFocusChange, true);
		window.removeEventListener('focusout', onFocusChange, true);
		probeEl?.remove();
		probeEl = null;
		lastKey = '';
	};
}
