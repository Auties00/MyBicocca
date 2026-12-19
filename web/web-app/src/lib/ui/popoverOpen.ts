/**
 * Whether a popover is open, in every browser the app supports: `:popover-open` from Chrome 114,
 * `:open` in Chrome 112 and 113 (the name it shipped with, where the other is a syntax error), and
 * the polyfill's class where neither exists.
 */
export function isPopoverOpen(element: Element): boolean {
	for (const selector of [':popover-open', ':open']) {
		try {
			return element.matches(selector);
		} catch {
			// Not a selector this browser knows: try the next.
		}
	}
	return element.classList.contains(':popover-open');
}
