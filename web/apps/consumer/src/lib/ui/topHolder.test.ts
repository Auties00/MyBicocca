import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { closeOnEscape, roomIn, topHolder } from './topHolder.ts';

const system = new Map<string, string>();
afterEach(() => {
	system.clear();
	vi.unstubAllGlobals();
});

class Box {
	parent?: Box;
	children: Box[] = [];
	style = { cssText: '' };
	/** Whether it places what is fixed in it by its own box. */
	constructor(
		readonly name = '',
		readonly at = { left: 0, top: 0, right: 0, bottom: 0 },
		readonly places = false
	) {}
	append(child: Box) {
		child.remove();
		child.parent = this;
		this.children.push(child);
	}
	remove() {
		if (this.parent) this.parent.children = this.parent.children.filter((e) => e !== this);
		this.parent = undefined;
	}
	contains(other: Box | null): boolean {
		return !!other && (other === this || this.contains(other.parent ?? null));
	}
	closest(selector: string): Box | null {
		return this.name === selector ? this : (this.parent?.closest(selector) ?? null);
	}
	getBoundingClientRect() {
		return this.style.cssText && !this.parent?.places
			? { left: 0, top: 0 }
			: this.style.cssText
				? this.parent!.at
				: this.at;
	}
}

function page(fullscreenElement: Box | null = null) {
	const body = new Box('body', { left: 0, top: 0, right: 360, bottom: 640 });
	vi.stubGlobal('HTMLElement', Box);
	vi.stubGlobal('window', { innerWidth: 360, innerHeight: 640 });
	vi.stubGlobal('getComputedStyle', () => ({
		getPropertyValue: (name: string) => system.get(name) ?? ''
	}));
	vi.stubGlobal('document', { body, fullscreenElement, createElement: () => new Box() });
	return body;
}
const holder = (box: Box) => topHolder(box as unknown as Element);
const room = (box: Box) => roomIn(box as unknown as HTMLElement);

it('a menu stands on the page, in the dialog of its button, or in the full screen', () => {
	const stage = new Box('stage');
	const body = page();
	const [button, dialog] = [new Box(), new Box('dialog[open]')];
	body.append(button);
	expect(holder(button)).toBe(body);
	body.append(dialog);
	dialog.append(button);
	expect(holder(button)).toBe(dialog);

	const full = page(stage);
	full.append(stage);
	stage.append(button);
	expect(holder(button)).toBe(stage);
	// A dialog over the video, in the full screen with it.
	stage.append(dialog);
	dialog.append(button);
	expect(holder(button)).toBe(dialog);
	// Something else is in full screen.
	const beside = new Box();
	full.append(beside);
	expect(holder(beside)).toBe(full);
});

it('a menu keeps to the part of its dialog in the window, and is placed from where that counts', () => {
	const body = page();
	expect(room(body)).toEqual({ left: 0, top: 0, right: 360, bottom: 640, origin: { x: 0, y: 0 } });
	const sheet = new Box('dialog[open]', { left: 0, top: 200, right: 360, bottom: 700 }, true);
	expect(room(sheet)).toEqual({
		left: 0,
		top: 200,
		right: 360,
		bottom: 640,
		origin: { x: 0, y: 200 }
	});
	expect(sheet.children).toEqual([]);
	// One neither moved nor on a layer of its own: fixed counts from the window.
	const still = new Box('dialog[open]', { left: 20, top: 100, right: 340, bottom: 500 });
	expect(room(still).origin).toEqual({ x: 0, y: 0 });
});

it('in a page zoomed with two fingers a menu has the room of the page, counted from its corner', () => {
	const body = page();
	const append = vi.spyOn(body, 'append');
	const plain = { left: 0, top: 0, right: 360, bottom: 640, origin: { x: 0, y: 0 } };
	expect(room(body)).toEqual(plain);
	// Nothing is measured, so nothing can differ, as long as the page is not zoomed.
	expect(append).not.toHaveBeenCalled();
	// As an iPad told it at 3.68 times: 589 px of the page lie to the left of the part on screen.
	Object.assign(body, { places: true, at: { left: -589, top: 0, right: 251, bottom: 698 } });
	Object.assign(document, { documentElement: { clientWidth: 840, clientHeight: 698 } });
	const visualViewport = { scale: 3.68, width: 227, height: 198 };
	vi.stubGlobal('window', { innerWidth: 227, innerHeight: 198, visualViewport });
	system.set('--safe-bottom', '20px');
	expect(room(body)).toEqual({
		left: -589,
		top: 0,
		right: 251,
		bottom: 678,
		origin: { x: -589, y: 0 }
	});
	expect(body.children).toEqual([]);
});

it('Escape closes the menu alone, and is left to a dialog over it', () => {
	const body = page();
	let press: ((event: unknown) => void) | undefined;
	vi.stubGlobal('Element', Box);
	vi.stubGlobal('window', {
		addEventListener: (_: string, listener: typeof press) => (press = listener),
		removeEventListener: () => (press = undefined)
	});
	const [sheet, question, menu] = [new Box('dialog[open]'), new Box('dialog[open]'), new Box()];
	body.append(sheet);
	body.append(question);
	let drawn = true;
	const hidePopover = vi.fn();
	Object.assign(menu, { hidePopover, getClientRects: () => (drawn ? [{}] : []) });
	const stop = closeOnEscape(menu as unknown as HTMLElement);
	const escape = (from: Box, key = 'Escape') => {
		hidePopover.mockClear();
		const preventDefault = vi.fn();
		press!({ key, target: from, defaultPrevented: false, preventDefault });
		return [hidePopover, preventDefault].map((told) => told.mock.calls.length);
	};
	sheet.append(menu);
	expect(escape(menu)).toEqual([1, 1]);
	expect(escape(menu, 'Tab')).toEqual([0, 0]);
	expect(escape(question)).toEqual([0, 0]);
	body.append(menu);
	expect(escape(menu)).toEqual([1, 1]);
	// Opened from a menu of the page, which stays open beneath.
	expect(escape(question)).toEqual([0, 0]);
	// Its sheet is closed, and it with it.
	drawn = false;
	expect(escape(menu)).toEqual([0, 0]);
	stop();
	expect(press).toBeUndefined();
});

it('a menu keeps clear of the notch and of the gesture handle, on the page and in a dialog', () => {
	system.set('--safe-top', '24px').set('--safe-bottom', '32px');
	const body = page();
	expect(room(body)).toMatchObject({ top: 24, bottom: 608 });
	const sheet = new Box('dialog[open]', { left: 0, top: 200, right: 360, bottom: 640 }, true);
	expect(room(sheet)).toMatchObject({ top: 200, bottom: 608 });
});

it.each(['Popover', 'TooltipHost'])('%s stands there only without a layer of its own', (name) => {
	const source = readFileSync(new URL(`./${name}.svelte`, import.meta.url), 'utf8');
	expect(source).toContain("CSS.supports('selector(:popover-open)')");
	expect(source).toMatch(/const holder = layered \? undefined : topHolder\(/);
	expect(source).toMatch(/const room = roomIn\(holder\);/);
	expect(source).not.toMatch(/document\.body\.append/);
});
