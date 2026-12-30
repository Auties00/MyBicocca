// Safari's page menu as Page Zoom drives it, against a stand-in Safari 15: its menu button opens and
// closes the menu, which shows the zoom between Decrement and Increment and the desktop site item.
// No simulator. A menu left open is used as it is, and one that does not close is an error (CI run
// 51320866412, iOS 15.5: a menu left open after "page zoom 50%" was pressed shut by every later
// restore, and 537 scenarios failed on "no Page Zoom").
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { desktopSite, Untouched, zoom, type Native } from './ui.ts';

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

/** iOS 27's menu as it was read (fixtures/ios-27-page-menu.xml); a press on its "Page Zoom" leaves a bar with the two buttons, named as on iOS 26.5. */
function safari27(state: { at: 'page' | 'menu' | 'bar'; percent: number }, bar = ['Decrease text size', 'Increase text size']) {
	const clicks: string[] = [];
	const tree = readFileSync(new URL('./fixtures/ios-27-page-menu.xml', import.meta.url), 'utf8');
	const items = [...tree.matchAll(/<XCUIElementTypeButton [^>]*>/g)].map(([tag]) => {
		const at = (name: string) => new RegExp(` ${name}="([^"]*)"`).exec(tag)![1].replaceAll('&amp;', '&');
		return { name: at('name'), label: at('label'), visible: at('visible') === 'true', y: Number(at('y')) };
	});
	const button = { ...items.find((i) => i.name === 'MoreMenuButton')!, visible: true };
	assert.ok(items.length > 12);
	const there = () => (state.at === 'menu' ? items : state.at === 'bar' ? bar.map((label) => ({ name: label, label, visible: true, y: 700 })) : [button]);
	const known = (id: string) => there().find((i) => i.name === id);
	const browser = {
		findElements: async (_using: string, predicate: string) =>
			there()
				.filter((i) => (/MATCHES|Translation/.test(predicate) ? false : predicate.includes('XCUIElementTypeStaticText') || predicate.includes(`"${i.label}"`) || predicate.includes(`"${i.name}"`)))
				.map((i) => ({ ELEMENT: i.name })),
		isElementDisplayed: async (id: string) => known(id)?.visible ?? false,
		getElementAttribute: async (id: string, name: string) => (name === 'label' ? known(id)!.label : name === 'name' ? id : name === 'type' ? 'XCUIElementTypeButton' : null),
		getElementRect: async (id: string) => ({ x: 24, y: known(id)!.y, width: 370, height: 68 }),
		elementClick: async (id: string) => {
			assert.ok(known(id)?.visible, `${id} was pressed out of sight`);
			clicks.push(id);
			if (id === 'MoreMenuButton') state.at = 'menu';
			else if (id === 'Page Zoom') state.at = 'bar';
			else if (bar.includes(id)) state.percent = STEPS[STEPS.indexOf(state.percent) + (id === bar[1] ? 1 : -1)];
			else assert.fail(`${id} was pressed`);
		},
		execute: async (name: string) => {
			assert.equal(name, 'mobile: tap', 'nothing is scrolled');
			state.at = 'page';
		}
	};
	const ui = { browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 402, height: 874 }) } as unknown as Native;
	return { ui, clicks };
}

test('iOS 27: Page Zoom behind its own item of the menu, by its two buttons, and closed after', async () => {
	const state = { at: 'page' as const, percent: 100 } as Parameters<typeof safari27>[0];
	const { ui, clicks } = safari27(state);
	assert.equal(await zoom(ui, 125, 100), 100);
	assert.deepEqual(state, { at: 'page', percent: 125 });
	assert.deepEqual(clicks, ['MoreMenuButton', 'Page Zoom', 'Increase text size', 'Increase text size']);
	assert.equal(await zoom(ui, 100, 125), 125);
	assert.deepEqual(state, { at: 'page', percent: 100 });
});

test('iOS 27: buttons of other names behind Page Zoom are an error that names them, the zoom untouched', { timeout: 30_000 }, async () => {
	const { ui } = safari27({ at: 'page', percent: 100 }, ['Smaller', 'Larger']);
	await assert.rejects(zoom(ui, 125, 100), (error: Error) => error instanceof Untouched && /"Page Zoom" was pressed .*"Smaller".*"Larger"/.test(error.message));
});

test('a mere heading "Page Zoom" over a percentage below the fold: the menu is scrolled to it as before', { timeout: 30_000 }, async () => {
	const state = { open: false, scrolled: false, percent: 100 };
	const clicks: string[] = [];
	const row = ['Decrement', 'percent', 'Increment'];
	const shown = () => ['PageFormatMenuButton', ...(state.open ? ['Page Zoom', 'Request Desktop Website', ...(state.scrolled ? row : [])] : [])];
	const labelOf = (id: string) => (id === 'percent' ? `${state.percent}%` : id);
	const browser = {
		findElements: async (_using: string, predicate: string) =>
			shown()
				.filter((id) => (predicate.includes('MATCHES') ? id === 'percent' : predicate.includes('Translation') ? false : predicate === 'type == "XCUIElementTypeButton"' ? id !== 'percent' && id !== 'Page Zoom' : predicate.includes(`"${id}"`)))
				.map((id) => ({ ELEMENT: id })),
		isElementDisplayed: async (id: string) => shown().includes(id),
		getElementAttribute: async (id: string, name: string) => (name === 'label' ? labelOf(id) : name === 'type' ? 'XCUIElementTypeButton' : null),
		getElementRect: async (id: string) => ({ x: 100 + 60 * Math.max(0, row.indexOf(id)), y: 300, width: 40, height: 40 }),
		elementClick: async (id: string) => {
			clicks.push(id);
			if (id === 'PageFormatMenuButton') state.open = !state.open;
			else if (row.includes(id)) state.percent = STEPS[STEPS.indexOf(state.percent) + (id === 'Increment' ? 1 : -1)];
		},
		execute: async () => {
			state.scrolled = true;
		}
	};
	const ui = { browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 874, height: 402 }) } as unknown as Native;
	assert.equal(await zoom(ui, 125, 100), 100);
	assert.equal(state.percent, 125);
	assert.equal(state.open, false);
	assert.deepEqual(clicks, ['PageFormatMenuButton', 'Page Zoom', 'Increment', 'Increment', 'PageFormatMenuButton']);
});

/** Safari 17.5's menu on a turned iPhone SE, 283 points of it in sight below 70: `site` is its item, 354 below its top; `never`: it never counts as shown. */
function lowMenu(site: string, never = false) {
	const state = { open: false, scrolled: 0, clicks: [] as string[], flicks: 0 };
	const places: Record<string, number> = { Reset: 0, 'Show Reader': 68, [site]: 354 };
	const top = (id: string) => (id === 'Page Settings' ? 7 : 70 + places[id]! - state.scrolled);
	const shown = (id: string) => id === 'Page Settings' || (state.open && !(never && id === site) && top(id) >= 60 && top(id) + 68 <= 353);
	const browser = {
		findElements: async (_using: string, predicate: string) => {
			if (predicate.includes('PageFormatMenuButton')) return [{ ELEMENT: 'Page Settings' }];
			const wanted = predicate.includes('MATCHES') ? 'Reset' : predicate;
			return Object.keys(places)
				.filter((id) => state.open && wanted.includes(id))
				.map((id) => ({ ELEMENT: id }));
		},
		isElementDisplayed: async (id: string) => shown(id),
		getElementAttribute: async (id: string, name: string) => (name === 'label' ? id : name === 'type' ? 'XCUIElementTypeButton' : id === 'Reset' ? '100%' : null),
		getElementRect: async (id: string) => ({ x: 175, y: top(id), width: 405, height: 68 }),
		elementClick: async (id: string) => {
			assert.ok(shown(id), `${id} was pressed out of sight`);
			state.clicks.push(id);
			state.open = id === 'Page Settings' ? !state.open : false;
		},
		execute: async (name: string, { fromY, toY }: { fromY: number; toY: number }) => {
			assert.equal(name, 'mobile: dragFromToWithVelocity');
			state.flicks++;
			state.scrolled = Math.max(0, Math.min(309, state.scrolled + 2 * (fromY - toY)));
		}
	};
	const ui = { browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 667, height: 375 }) } as unknown as Native;
	return { ui, state };
}

test("the desktop site's item below the fold of a low menu is scrolled to and pressed", { timeout: 30_000 }, async () => {
	const { ui, state } = lowMenu('Request Desktop Website');
	await desktopSite(ui, true);
	assert.deepEqual(state.clicks, ['Page Settings', 'Request Desktop Website']);
	assert.equal(state.flicks, 1);
});

test('a site that already is as asked leaves the low menu closed', { timeout: 30_000 }, async () => {
	const { ui, state } = lowMenu('Request Mobile Website');
	await desktopSite(ui, true);
	assert.deepEqual(state.clicks, ['Page Settings', 'Page Settings']);
});

test('an item that never comes into sight is an error, and the low menu is closed again', { timeout: 30_000 }, async () => {
	const { ui, state } = lowMenu('Request Desktop Website', true);
	await assert.rejects(desktopSite(ui, true), (error: Error) => error instanceof Untouched && /offers neither/.test(error.message));
	assert.equal(state.open, false);
});

/**
 * iPadOS 18.6: the menu without a site item, and the sheet its "More" opens, `label` its page's site item.
 * `done`: whether the sheet shows its button.
 */
function menuWithMore(label: string, done = true) {
	const state = { at: 'page' as 'page' | 'menu' | 'sheet', clicks: [] as string[] };
	const holds = {
		page: ['PageFormatMenuButton'],
		menu: ['Hide Distracting Items', 'MoreMenuItem', 'PageFormatMenuButton'],
		sheet: ['ToggleDesktopMobileWebsite', 'RequestDesktopSitePreferenceSwitchCell', ...(done ? ['Done'] : [])]
	};
	const labels: Record<string, string> = { ToggleDesktopMobileWebsite: label, RequestDesktopSitePreferenceSwitchCell: 'Request Desktop Website' };
	const named = (id: string, predicate: string) => !predicate.includes(`name != "${id}"`) && (predicate.includes(`"${id}"`) || predicate.includes(`"${labels[id]}"`));
	const browser = {
		findElements: async (_using: string, predicate: string) =>
			holds[state.at].filter((id) => named(id, predicate) || !/label|name|value/.test(predicate)).map((id) => ({ ELEMENT: id })),
		isElementDisplayed: async () => true,
		getElementAttribute: async (id: string, name: string) => (name === 'label' ? (labels[id] ?? id) : name === 'type' ? 'XCUIElementTypeButton' : null),
		getElementRect: async () => ({ x: 100, y: 100, width: 89, height: 44 }),
		elementClick: async (id: string) => {
			state.clicks.push(id);
			if (id === 'PageFormatMenuButton') state.at = state.at === 'page' ? 'menu' : 'page';
			else if (id === 'MoreMenuItem') state.at = 'sheet';
			else if (id === 'Done') state.at = 'page';
		}
	};
	const ui = { browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 1180, height: 820 }) } as unknown as Native;
	return { ui, state };
}

test("the mobile site behind the menu's More (iPadOS 18.6) is asked for by the page's own item", { timeout: 30_000 }, async () => {
	const { ui, state } = menuWithMore('Request Mobile Website');
	await desktopSite(ui, false);
	assert.deepEqual(state.clicks, ['PageFormatMenuButton', 'MoreMenuItem', 'ToggleDesktopMobileWebsite', 'Done']);
});

test("a site that already is as asked: its setting for the whole site is not pressed behind the menu's More", { timeout: 30_000 }, async () => {
	const { ui, state } = menuWithMore('Request Mobile Website');
	await desktopSite(ui, true);
	assert.deepEqual(state.clicks, ['PageFormatMenuButton', 'MoreMenuItem', 'Done']);
});

test("a sheet behind the menu's More that does not close is an error, and its setting for the whole site is never pressed", { timeout: 60_000 }, async () => {
	const { ui, state } = menuWithMore('Request Mobile Website', false);
	await assert.rejects(desktopSite(ui, true), /stayed open/);
	await desktopSite(ui, true).catch(() => {});
	assert.ok(!state.clicks.includes('RequestDesktopSitePreferenceSwitchCell'), state.clicks.join(', '));
});
