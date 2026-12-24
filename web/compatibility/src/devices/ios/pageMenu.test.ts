// Safari's page menu as Page Zoom drives it, against a stand-in Safari 15: its menu button opens and
// closes the menu, which shows the zoom between Decrement and Increment and the desktop site item.
// No simulator. A menu left open is used as it is, and one that does not close is an error (CI run
// 51320866412, iOS 15.5: a menu left open after "page zoom 50%" was pressed shut by every later
// restore, and 537 scenarios failed on "no Page Zoom").
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Untouched, zoom, type Native } from './ui.ts';

const STEPS = [50, 75, 85, 100, 115, 125, 150, 175, 200, 250, 300];

/** Safari 15's menu: `stuck` presses of its button leave an open menu open. */
function safari(state: { open: boolean; percent: number; stuck: number }) {
	const clicks: string[] = [];
	const shown = (): string[] => (state.open ? ['dec', 'pct', 'inc', 'site', 'ws', 'menu'] : ['menu']);
	const find = (predicate: string): string[] => {
		// iPadOS 15's menu holds a "Website Settings" item (name WebsiteSettings), which a label alone matches.
		if (predicate.includes('PageFormatMenuButton')) {
			if (predicate.includes('label IN') && !predicate.includes('NOT (name IN {"WebsiteSettings"})') && state.open) return ['ws', 'menu'];
			return ['menu'];
		}
		if (predicate.includes('Request Desktop Website')) return state.open ? ['site'] : [];
		if (predicate.includes('MATCHES')) return state.open ? ['pct'] : [];
		if (predicate.includes('Decrement')) return state.open ? ['dec'] : [];
		if (predicate.includes('Increment')) return state.open ? ['inc'] : [];
		if (predicate.includes('Translation')) return [];
		// Safari 18's zoom buttons: Safari 15 has none.
		if (predicate.includes('textformat.size')) return [];
		if (predicate.includes('XCUIElementTypeButton') || predicate.includes('XCUIElementTypeStaticText')) return shown();
		return [];
	};
	const labels: Record<string, string> = { menu: 'Page Settings', dec: 'Decrement', pct: 'Reset', inc: 'Increment', site: 'Request Desktop Website', ws: 'Website Settings' };
	const rects: Record<string, { x: number; y: number; width: number; height: number }> = {
		menu: { x: 10, y: 10, width: 40, height: 40 },
		dec: { x: 100, y: 100, width: 60, height: 40 },
		pct: { x: 200, y: 100, width: 60, height: 40 },
		inc: { x: 300, y: 100, width: 60, height: 40 },
		site: { x: 100, y: 200, width: 260, height: 40 },
		ws: { x: 100, y: 250, width: 260, height: 40 }
	};
	const browser = {
		findElements: async (_using: string, value: string) => find(value).map((id) => ({ ELEMENT: id })),
		isElementDisplayed: async (id: string) => shown().includes(id),
		getElementAttribute: async (id: string, name: string) =>
			name === 'label' ? labels[id] : name === 'value' ? (id === 'pct' ? `${state.percent}%` : null) : name === 'type' ? 'XCUIElementTypeButton' : null,
		getElementRect: async (id: string) => rects[id],
		elementClick: async (id: string) => {
			clicks.push(id);
			if (id === 'ws') throw Error("The menu's Website Settings item was pressed: the site's settings now cover Safari");
			if (id === 'menu') {
				if (state.open && state.stuck > 0) state.stuck--;
				else state.open = !state.open;
			} else if (id === 'dec' || id === 'inc') {
				state.percent = STEPS[STEPS.indexOf(state.percent) + (id === 'inc' ? 1 : -1)];
			}
		}
	};
	const ui = { browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 390, height: 844 }) } as unknown as Native;
	return { ui, clicks };
}

test('Page Zoom uses a page menu left open instead of pressing it shut, and closes it after', async () => {
	const state = { open: true, percent: 50, stuck: 0 };
	const { ui, clicks } = safari(state);
	assert.equal(await zoom(ui, 100), 50);
	assert.equal(state.percent, 100);
	assert.notEqual(clicks[0], 'menu', 'the open menu was pressed first');
	assert.equal(state.open, false);
});

test('Page Zoom presses the menu button again when one press left the menu open', async () => {
	const state = { open: false, percent: 100, stuck: 1 };
	const { ui, clicks } = safari(state);
	assert.equal(await zoom(ui, 125), 100);
	assert.equal(state.percent, 125);
	assert.equal(state.open, false);
	assert.deepEqual(clicks.filter((c) => c === 'menu').length, 3);
});

test('a page menu that does not close is an error, not a later scenario’s "no Page Zoom"', async () => {
	const state = { open: false, percent: 100, stuck: Infinity };
	const { ui } = safari(state);
	await assert.rejects(zoom(ui, 100), (error: Error) => !(error instanceof Untouched) && /page menu stayed open/.test(error.message));
});

test('a page menu that does not open leaves the zoom untouched', async () => {
	const state = { open: false, percent: 100, stuck: 0 };
	const { ui } = safari(state);
	// The button does nothing: the menu never shows.
	(ui.browser as unknown as { elementClick: (id: string) => Promise<void> }).elementClick = async () => {};
	await assert.rejects(zoom(ui, 125), (error: Error) => error instanceof Untouched && /did not open/.test(error.message));
});

test("closing the page menu presses its button, never the menu's Website Settings item (iPadOS 15)", async () => {
	const state = { open: false, percent: 100, stuck: 0 };
	const { ui, clicks } = safari(state);
	assert.equal(await zoom(ui, 85), 100);
	assert.equal(state.open, false);
	assert.ok(!clicks.includes('ws'));
});

test('a page menu whose button opened something else is closed again, not left over the page', async () => {
	const state = { open: false, percent: 100, stuck: 0 };
	const { ui, clicks } = safari(state);
	// The press opens a menu with nothing this suite knows in it: neither the site item nor Page Zoom.
	const browser = ui.browser as unknown as { findElements: (using: string, value: string) => Promise<{ ELEMENT: string }[]> };
	const find = browser.findElements;
	browser.findElements = async (using, value) =>
		value.includes('PopoverDismissRegion') ? (state.open ? [{ ELEMENT: 'outside' }] : []) : value.includes('Request Desktop Website') || value.includes('MATCHES') ? [] : find(using, value);
	const shownBefore = (ui.browser as unknown as { isElementDisplayed: (id: string) => Promise<boolean> }).isElementDisplayed;
	(ui.browser as unknown as { isElementDisplayed: (id: string) => Promise<boolean> }).isElementDisplayed = async (id) => (id === 'outside' ? state.open : shownBefore(id));
	const click = (ui.browser as unknown as { elementClick: (id: string) => Promise<void> }).elementClick;
	(ui.browser as unknown as { elementClick: (id: string) => Promise<void> }).elementClick = async (id) => {
		if (id === 'outside') {
			clicks.push(id);
			state.open = false;
		} else await click(id);
	};
	await assert.rejects(zoom(ui, 125), (error: Error) => error instanceof Untouched && /did not open/.test(error.message));
	assert.deepEqual(clicks, ['menu', 'outside']);
	assert.equal(state.open, false);
});

/** Safari 18 and later: Page Zoom as two buttons named for the text, with no percentage to read. */
function safari18(state: { open: boolean; percent: number }) {
	const clicks: string[] = [];
	const shown = (): string[] => (state.open ? ['smaller', 'larger', 'hide', 'menu'] : ['menu']);
	const find = (predicate: string): string[] => {
		if (predicate.includes('PageFormatMenuButton')) return ['menu'];
		if (predicate.includes('textformat.size.smaller')) return state.open ? ['smaller'] : [];
		if (predicate.includes('textformat.size.larger')) return state.open ? ['larger'] : [];
		if (predicate.includes('XCUIElementTypeButton') || predicate.includes('XCUIElementTypeStaticText')) return shown();
		return [];
	};
	const labels: Record<string, string> = { menu: 'Page Menu', smaller: 'textformat.size.smaller', larger: 'textformat.size.larger', hide: 'Hide Distracting Items' };
	const browser = {
		findElements: async (_using: string, value: string) => find(value).map((id) => ({ ELEMENT: id })),
		isElementDisplayed: async (id: string) => shown().includes(id),
		getElementAttribute: async (id: string, name: string) => (name === 'label' ? labels[id] : name === 'type' ? 'XCUIElementTypeButton' : null),
		getElementRect: async () => ({ x: 0, y: 0, width: 40, height: 40 }),
		elementClick: async (id: string) => {
			clicks.push(id);
			if (id === 'menu') state.open = !state.open;
			else state.percent = STEPS[STEPS.indexOf(state.percent) + (id === 'larger' ? 1 : -1)];
		}
	};
	const ui = { browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 390, height: 844 }) } as unknown as Native;
	return { ui, clicks };
}

test('Safari 18 and later: Page Zoom by its two buttons, from the zoom the device set last, and the menu closed', async () => {
	const state = { open: false, percent: 100 };
	const { ui, clicks } = safari18(state);
	assert.equal(await zoom(ui, 125, 100), 100);
	assert.equal(state.percent, 125);
	assert.equal(state.open, false);
	assert.equal(await zoom(ui, 85, 125), 125);
	assert.equal(state.percent, 85);
	// 100 to 125 is two steps (115 between), 125 to 85 three.
	assert.deepEqual(clicks.filter((c) => c !== 'menu'), ['larger', 'larger', 'smaller', 'smaller', 'smaller']);
});

test('Safari 18 and later: with no zoom known, no percentage is guessed', async () => {
	const { ui } = safari18({ open: false, percent: 100 });
	await assert.rejects(zoom(ui, 125), /shows no Page Zoom/);
});
