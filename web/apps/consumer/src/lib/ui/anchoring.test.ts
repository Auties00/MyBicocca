import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { anchors, anchorsBadly } from './anchoring.ts';

const source = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const popover = source('./Popover.svelte');
const eventPopover = source('../features/calendar/components/EventPopover.svelte');

afterEach(() => vi.unstubAllGlobals());

const browser = (vendor: string, knows: readonly string[]) => {
	vi.stubGlobal('navigator', { vendor });
	vi.stubGlobal('CSS', { supports: (property: string) => knows.includes(property) });
	return [anchors(), anchorsBadly()];
};

it('Safari never anchors, in any version: an anchored box can stop its page', () => {
	const all = ['anchor-name', 'position-area'];
	expect(browser('Apple Computer, Inc.', all)).toEqual([false, true]);
	expect(browser('Apple Computer, Inc.', [])).toEqual([false, false]);
	expect(browser('Google Inc.', all)).toEqual([true, false]);
	expect(browser('', all)).toEqual([true, false]);
	// Chrome 125 to 128.
	expect(browser('Google Inc.', ['anchor-name'])).toEqual([false, false]);
});

it('placed by hand, nothing of the anchoring is left in the styles', () => {
	for (const styles of [popover, eventPopover]) {
		const byHand = /\n\t\.manual \{([^}]*)\}/.exec(styles)![1];
		expect(byHand).toContain('position-area: none;');
		expect(byHand).toContain('position-try-fallbacks: none;');
	}
	// The details name their anchor in the styles, the menus on themselves (Popover.svelte.test.ts).
	expect(popover).not.toMatch(/\n\s*position-anchor:/);
	expect(/\n\t\.manual \{([^}]*)\}/.exec(eventPopover)![1]).toContain('position-anchor: auto;');
});
