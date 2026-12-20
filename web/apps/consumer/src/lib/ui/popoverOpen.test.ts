import { describe, expect, it } from 'vitest';
import { isPopoverOpen } from './popoverOpen.ts';

/** An element whose browser knows only the given selectors, and has the given ones open. */
function element(known: string[], open: string[], classes: string[] = []) {
	return {
		matches(selector: string) {
			if (!known.includes(selector)) throw new SyntaxError(`'${selector}' is not a valid selector`);
			return open.includes(selector);
		},
		classList: { contains: (name: string) => classes.includes(name) }
	} as unknown as Element;
}

describe('isPopoverOpen', () => {
	it('reads :popover-open where the browser knows it', () => {
		expect(isPopoverOpen(element([':popover-open'], [':popover-open']))).toBe(true);
		expect(isPopoverOpen(element([':popover-open'], []))).toBe(false);
	});

	it('reads :open in Chrome 112 and 113', () => {
		expect(isPopoverOpen(element([':open'], [':open']))).toBe(true);
		expect(isPopoverOpen(element([':open'], []))).toBe(false);
	});

	it("reads the polyfill's class where neither selector exists", () => {
		expect(isPopoverOpen(element([], [], [':popover-open']))).toBe(true);
		expect(isPopoverOpen(element([], []))).toBe(false);
	});
});
