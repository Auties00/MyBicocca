import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { focusBack, installOpenerTracking, movedByLayer } from './opener.ts';
import { tooltip, tooltipState } from './tooltip.svelte.ts';

let page: EventTarget & { activeElement: unknown; elementFromPoint: () => unknown };
/* What the page shows where the button is: the button, a bar over it, or nothing out of the window. */
let there: unknown;
let stop: () => void;

beforeEach(() => {
	page = Object.assign(new EventTarget(), {
		activeElement: null,
		elementFromPoint: () => there
	});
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
		matches: (selector: string) => selector === ':focus-visible',
		contains: (other: unknown) => other === node,
		getBoundingClientRect: () => ({ left: 0, top: 0, width: 44, height: 44 })
	});
	const remove = tooltip(text)(node as unknown as HTMLElement);
	there = node;
	return {
		/** A mouse comes over it, a tooltip having just gone: it shows at once. */
		hover() {
			node.dispatchEvent(Object.assign(new Event('pointerenter'), { pointerType: 'mouse' }));
		},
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

it('stays away as a menu gives the focus back after a finger, and comes back after a key', async () => {
	const more = Object.assign(new EventTarget(), {
		textContent: '',
		getAttribute: () => 'Altre azioni',
		matches: () => true,
		focus: () => more.dispatchEvent(new Event('focus'))
	}) as unknown as HTMLElement;
	const remove = tooltip('Altre azioni')(more);
	page.dispatchEvent(new Event('pointerdown'));
	focusBack(more);
	expect(shown()).toBeUndefined();
	more.focus();
	expect(shown()).toBe('Altre azioni');
	more.dispatchEvent(new Event('blur'));
	await Promise.resolve();
	expect(shown()).toBeUndefined();
	page.dispatchEvent(new Event('keydown'));
	focusBack(more);
	expect(shown()).toBe('Altre azioni');
	if (remove) remove();
	await Promise.resolve();
});

it('stays away as a dialog opened by finger focuses its first button, and comes after a key', async () => {
	const manual = button('Inserisci codice manualmente');
	page.dispatchEvent(new Event('pointerdown'));
	/* A layer that moves the focus from within another's move leaves the outer one's as it is. */
	movedByLayer(() => {
		movedByLayer(() => {});
		manual.focus();
	});
	expect(shown()).toBeUndefined();
	await manual.blur();
	page.dispatchEvent(new Event('keydown'));
	movedByLayer(() => manual.focus());
	expect(shown()).toBe('Inserisci codice manualmente');
	await manual.remove();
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

it('stays with a control the keyboard scrolled to, until that is out of sight', async () => {
	const more = button('Altre azioni');
	page.dispatchEvent(new Event('keydown'));
	more.focus();
	expect(tooltipState.scrolled()).toBe(true);
	expect(shown()).toBe('Altre azioni');
	/* Under a bar, or out of the window. */
	for (const other of [{}, null]) {
		there = other;
		more.focus();
		expect(tooltipState.scrolled()).toBe(false);
		expect(shown()).toBeUndefined();
	}
	await more.remove();
});

it('goes as a finger scrolls, though the button had it by keyboard', async () => {
	const more = button('Altre azioni');
	page.dispatchEvent(new Event('keydown'));
	more.focus();
	page.dispatchEvent(new Event('pointerdown'));
	expect(tooltipState.scrolled()).toBe(false);
	expect(shown()).toBeUndefined();
	await more.remove();
});

it('goes as the page scrolls under a mouse', async () => {
	const more = button('Altre azioni');
	const share = button('Condividi');
	page.dispatchEvent(new Event('keydown'));
	more.focus();
	share.hover();
	expect(shown()).toBe('Condividi');
	expect(tooltipState.scrolled()).toBe(false);
	expect(shown()).toBeUndefined();
	await more.remove();
	await share.remove();
});
