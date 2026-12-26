import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { hideMenusUnder } from './menusUnderModal.ts';

/** A page with an open account menu, a toast, a menu inside a sheet, and the sign-out dialog. */
function page() {
	const { document } = parseHTML(`<html><body>
		<div id="account" popover="auto" class=":popover-open"><button id="signout">Esci dall'account</button></div>
		<div id="bare" popover="" class=":popover-open"></div>
		<div id="closed" popover="auto"></div>
		<div id="toast" popover="manual" class=":popover-open"></div>
		<dialog id="dialog"><div id="inside" popover="auto" class=":popover-open"></div></dialog>
		<div id="holder" popover="auto" class=":popover-open"><dialog id="held"></dialog></div>
	</body></html>`);
	const hidden: string[] = [];
	for (const surface of document.querySelectorAll('[popover]'))
		(surface as unknown as HTMLElement).hidePopover = () => {
			hidden.push(surface.id);
			surface.classList.remove(':popover-open');
		};
	const get = (id: string) => document.getElementById(id) as unknown as HTMLElement;
	return { get, hidden };
}

describe('a modal dialog opening', () => {
	it('hides the open auto popovers under it where popovers are polyfilled', () => {
		const { get, hidden } = page();
		hideMenusUnder(get('dialog'), false);
		expect(hidden).toEqual(['account', 'bare', 'holder']);
	});

	it('leaves the messages, a menu inside it, one it stands in, and closed ones', () => {
		const { get, hidden } = page();
		hideMenusUnder(get('held'), false);
		expect(hidden).toEqual(['account', 'bare', 'inside']);
		expect(hidden).not.toContain('toast');
		expect(hidden).not.toContain('closed');
	});

	it('leaves everything to the browser where popovers are its own', () => {
		const { get, hidden } = page();
		hideMenusUnder(get('dialog'), true);
		expect(hidden).toEqual([]);
	});
});
