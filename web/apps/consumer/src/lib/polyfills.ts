/*
 * What older browsers lack of the language itself: Safari before 17.4 and the Chrome that Android 12
 * to 14 shipped with. The page imports this before anything else. So must each worker, which shares
 * nothing with the page: the catalogue's search failed on those iPhones for want of it.
 */
import 'core-js/modules/es.array.to-sorted.js';
import 'core-js/modules/es.array.to-reversed.js';
import 'core-js/modules/es.map.group-by.js';
import 'core-js/modules/es.array.at.js';
import 'core-js/modules/es.string.at-alternative.js';
import 'core-js/modules/es.array.find-last.js';
import 'core-js/modules/es.array.find-last-index.js';
import 'core-js/modules/es.object.has-own.js';
import 'core-js/modules/web.structured-clone.js';

/*
 * Chrome before 98 keeps no reason with an abort, and before 100 has no throwIfAborted: on Android 12
 * a lesson asked whether it was still wanted and failed before it loaded.
 */
if (typeof AbortController !== 'undefined' && !('reason' in AbortSignal.prototype)) {
	const reasons = new WeakMap<AbortSignal, unknown>();
	const abort = AbortController.prototype.abort;
	AbortController.prototype.abort = function (this: AbortController, reason?: unknown) {
		if (!this.signal.aborted)
			reasons.set(
				this.signal,
				reason === undefined ? new DOMException('This operation was aborted', 'AbortError') : reason
			);
		abort.call(this);
	};
	Object.defineProperty(AbortSignal.prototype, 'reason', {
		configurable: true,
		get(this: AbortSignal) {
			return reasons.get(this);
		}
	});
}
if (typeof AbortSignal !== 'undefined' && !('throwIfAborted' in AbortSignal.prototype)) {
	Object.defineProperty(AbortSignal.prototype, 'throwIfAborted', {
		configurable: true,
		writable: true,
		value(this: AbortSignal) {
			if (this.aborted)
				throw this.reason ?? new DOMException('This operation was aborted', 'AbortError');
		}
	});
}

/* Enough for what the app asks: whether an element has a box. Workers have no elements. */
if (typeof Element !== 'undefined' && !('checkVisibility' in Element.prototype)) {
	Object.defineProperty(Element.prototype, 'checkVisibility', {
		configurable: true,
		writable: true,
		value(this: Element) {
			return this.getClientRects().length > 0;
		}
	});
}

/* Chrome before 108 has no `dvh`. `legacyStyles.ts` writes those heights in terms of this one. */
if (typeof document !== 'undefined' && !CSS.supports('height: 1dvh')) {
	const measure = () =>
		document.documentElement.style.setProperty('--window-vh', `${window.innerHeight / 100}px`);
	measure();
	window.addEventListener('resize', measure);
}

/*
 * Firefox before 128 and Safari before 16.4 register no custom properties (`@property`): a value
 * such as ListDetail's `1em` stays unresolved and is read where it is used. The page says so to its
 * styles.
 */
if (typeof document !== 'undefined' && !('registerProperty' in CSS)) {
	document.documentElement.dataset.unregistered = '';
}

/**
 * Whether the browser itself knows inert. Where it does not, what inert switches off takes no tap
 * (base.css) but can still take the focus.
 */
export const nativeInert = typeof HTMLElement === 'undefined' || 'inert' in HTMLElement.prototype;

/*
 * Chrome before 102 has no inert. Svelte sets it as a property, which there never becomes the
 * attribute base.css keys off (switched off, a faded scrim still took every tap): it does here.
 */
if (!nativeInert) {
	Object.defineProperty(HTMLElement.prototype, 'inert', {
		configurable: true,
		get(this: HTMLElement) {
			return this.hasAttribute('inert');
		},
		set(this: HTMLElement, value: boolean) {
			this.toggleAttribute('inert', Boolean(value));
		}
	});
}
