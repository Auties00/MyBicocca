import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { curtain } from '#lib/ui/curtain.svelte.ts';

const page = new EventTarget();
vi.stubGlobal('window', page);
vi.stubGlobal('document', { querySelector: () => null });
vi.stubGlobal('HTMLElement', class {});

const { installShortcuts } = await import('./shortcuts.ts');

let asked: string[];
let stop: () => void;
beforeEach(() => {
	asked = [];
	stop = installShortcuts({
		openPalette: () => asked.push('palette'),
		toggleSidebar: () => asked.push('sidebar'),
		openShortcuts: () => asked.push('shortcuts'),
		go: (path) => asked.push(path)
	});
});
afterEach(() => {
	stop();
	curtain.down = false;
});

const press = (key: string, ctrlKey = false) => {
	const event = Object.assign(new Event('keydown', { cancelable: true }), { key, ctrlKey });
	page.dispatchEvent(event);
	return event.defaultPrevented;
};
const all = () => [
	press('k', true),
	press('b', true),
	press('/'),
	press('?'),
	press('g'),
	press('c')
];

it('the app’s shortcuts open what they are for', () => {
	expect(all()).toEqual([true, true, true, true, true, true]);
	expect(asked).toEqual(['palette', 'sidebar', 'palette', 'shortcuts', 'calendar']);
});

it('none works while the app is locked, or its search would come up after the PIN', () => {
	curtain.down = true;
	expect(all()).toEqual([false, false, false, false, false, false]);
	expect(asked).toEqual([]);
	curtain.down = false;
	expect(press('c')).toBe(false);
	expect(asked).toEqual([]);
});
