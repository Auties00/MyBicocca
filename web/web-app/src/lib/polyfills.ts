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

/*
 * Chrome before 102 has no inert. Svelte sets it as a property, which there never becomes the
 * attribute base.css keys off (switched off, a faded scrim still took every tap): it does here.
 */
if (typeof HTMLElement !== 'undefined' && !('inert' in HTMLElement.prototype)) {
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
