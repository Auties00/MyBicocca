// What stands over the page that is not the page's: questions of the browser's and the system's, sheets and menus.
import { wait as delay } from './timing.ts';
import type { View } from './view.ts';
import { CAMERA_REFUSED, CLOSERS, COVERS, PAGE_BUTTONS, POPUPS, buttons } from './popups.ts';
import * as ui from './ui.ts';

export async function answer(d: View): Promise<string[]> {
	const answered: string[] = [];
	const page = new Set(await ui.find(d.native, '-ios class chain', PAGE_BUTTONS));
	for (const popup of POPUPS) {
		if (!(await ui.displayed(d.native, popup.find)).length) continue;
		if (popup.keyboardDown && (await d.driverSeesKeys())) continue;
		const decline =
			(await ui.displayed(d.native, buttons(popup))).find((id) => !page.has(id)) ??
			(popup.below ? await ui.fromBelow(d.native, buttons(popup), page) : undefined);
		if (!decline) continue;
		await d.driver.elementClick(decline);
		answered.push(popup.name);
		await delay(800);
	}
	return answered;
}

/** Declines Safari's camera question, where it stands over the page; whether it did. */
export async function refuseCamera(d: View): Promise<boolean> {
	const [decline] = await ui.find(d.native, '-ios class chain', CAMERA_REFUSED);
	if (!decline) return false;
	await d.driver.elementClick(decline);
	await delay(800);
	return true;
}

export async function windows(d: View): Promise<string[]> {
	const names = await d.covers();
	// Seen clear as the scenario ended: the next reset need not look again.
	d.core.clear = !names.length;
	return names;
}

/**
 * What of Safari's or the system's own covers the page: an alert or a sheet, a popover or menu (the
 * region that closes it), or something modal that leaves the web view taking no touch. iPadOS 15's
 * "Settings for 127.0.0.1" sheet, opened by a press meant for the page menu's button, was none of
 * the first and covered Safari for every later scenario (CI run 51320866412). With the keyboard up
 * the web view's middle may be under the keys: then only alerts, sheets and popovers count.
 */
export async function covers(d: View): Promise<string[]> {
	const names: string[] = [];
	for (const id of await ui.displayed(d.native, COVERS)) {
		// Gone between being found and being read: it covers nothing.
		const label = await ui.labelOf(d.native, id).catch((error: unknown) => ui.gone(error) || undefined);
		if (label !== undefined) names.push(label || 'an untitled alert, sheet or menu');
	}
	if (names.length || (await d.keyboardShown())) return names;
	const [view] = await ui.find(d.native, '-ios class chain', '**/XCUIElementTypeWebView');
	if (!view || String(await d.driver.getElementAttribute(view, 'hittable')) !== 'false') return names;
	const [bar] = await ui.displayed(d.native, 'type == "XCUIElementTypeNavigationBar"');
	const title = bar ? await ui.labelOf(d.native, bar) : '';
	return [`${title || 'something'} over the page, which takes no touch`];
}

/**
 * Closes what covers the page, as a person would (its Done, Cancel or Close, or a touch outside a
 * menu), else by starting the browser again; says what it was. Nothing of the page's own is pressed.
 */
export async function uncover(d: View): Promise<string[]> {
	const found = await d.covers();
	if (!found.length) return found;
	const page = new Set(await ui.find(d.native, '-ios class chain', PAGE_BUTTONS));
	for (let attempt = 0; attempt < 2; attempt++) {
		const closer = (await ui.displayed(d.native, ui.labelled(CLOSERS))).find((id) => !page.has(id));
		const id = closer ?? (await ui.displayed(d.native, 'name == "PopoverDismissRegion"'))[0];
		if (!id) break;
		await d.driver.elementClick(id);
		await delay(800);
		if (!(await d.covers()).length) return found;
	}
	await d.reopenNow(d.core.blank);
	return found;
}

/** At launch: the page is what the screen shows, and not behind a tab or a sheet of the browser's own. */
export async function inSight(d: View) {
	const { core } = d;
	const over = await d.covers();
	const keys = await d.keyboardShown();
	if (!over.length && !keys) return;
	console.log(`As the browser started, ${over.join('; ') || `the keyboard was up, ${await d.focus()}`}: it is started again`);
	await d.reopenNow(core.blank);
}
