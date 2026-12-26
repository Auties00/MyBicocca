import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installOpenerTracking } from './opener.ts';
import { tooltip, tooltipState } from './tooltip.svelte.ts';

let page: EventTarget & { activeElement: unknown };
let stop: () => void;

beforeEach(() => {
	page = Object.assign(new EventTarget(), { activeElement: null });
	vi.stubGlobal('document', page);
	stop = installOpenerTracking(page as unknown as Document);
});
afterEach(() => {
	stop();
	vi.unstubAllGlobals();
});

/** A button with a tooltip, the browser drawing its focus as a keyboard's. */
function button(text: string) {
	const node = Object.assign(new EventTarget(), {
		textContent: '',
		getAttribute: () => text,
		matches: (selector: string) => selector === ':focus-visible'
	});
	const remove = tooltip(text)(node as unknown as HTMLElement);
	return {
		focus() {
			page.activeElement = node;
			node.dispatchEvent(new Event('focus'));
		},
		/** The focus goes elsewhere on the page. */
		async blur() {
			page.activeElement = null;
			node.dispatchEvent(new Event('blur'));
			await Promise.resolve();
		},
		/** The page loses the focus to the browser, and has it back. */
		async leaveAndReturn() {
			node.dispatchEvent(new Event('blur'));
			await Promise.resolve();
			expect(tooltipState.current).toBeNull();
			node.dispatchEvent(new Event('focus'));
		},
		async remove() {
			if (remove) remove();
			await Promise.resolve();
		}
	};
}

const shown = () => tooltipState.current?.text;

it('stays away as the page has its focus back after a finger', async () => {
	const more = button('Altre azioni');
	page.dispatchEvent(new Event('pointerdown'));
	more.focus();
	await more.leaveAndReturn();
	expect(shown()).toBeUndefined();
	await more.remove();
});

it('is back with the page after a key', async () => {
	const more = button('Altre azioni');
	page.dispatchEvent(new Event('pointerdown'));
	page.dispatchEvent(new Event('keydown'));
	more.focus();
	expect(shown()).toBe('Altre azioni');
	await more.leaveAndReturn();
	expect(shown()).toBe('Altre azioni');
	await more.remove();
});

it('comes with the focus on another button, though no key was heard since the finger', async () => {
	const more = button('Altre azioni');
	const share = button('Condividi');
	page.dispatchEvent(new Event('pointerdown'));
	more.focus();
	await more.leaveAndReturn();
	await more.blur();
	share.focus();
	expect(shown()).toBe('Condividi');
	await share.blur();
	more.focus();
	expect(shown()).toBe('Altre azioni');
	await more.remove();
	await share.remove();
});
