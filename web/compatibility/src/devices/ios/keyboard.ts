// The on-screen keyboard: whether it is up, waiting for it, bringing a minimized one back and putting it away.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { wait as delay } from './timing.ts';
import { messageOf } from '../../errors.ts';
import { Abandoned, DeviceDied, DeviceFault } from '../device.ts';
import type { View } from './view.ts';
import { PAGE_BUTTONS, died } from './popups.ts';
import { BLUR, FIELD_COVER, TYPING_ROOM, type TypingRoom } from './scripts.ts';
import { until } from './shell.ts';
import * as ui from './ui.ts';
import { isTablet } from './versions.ts';

/** How long the menu of the minimized keyboard's bar may take to open: 2 s on a slow Mac (CI run 52676678460). */
const BAR_MENU = 5000;
/** The keyboard did not go down when it was put away. */
class KeysStayed extends Error {
	override name = 'KeysStayed';
}

export async function keyboardShown(d: View): Promise<boolean> {
	return (await d.driverSeesKeys()) || d.pageHasKeys();
}

/**
 * Whether the iPad's keyboard is minimized to its shortcut bar over the page's foot, a field in use: 69 of 777 px
 * on iPadOS 18.6, where the page was then moved up in its window and what is fixed with it (CI run 52878852159).
 */
export async function keyboardMinimized(d: View): Promise<boolean> {
	if (await d.keyboardShown()) return false;
	const { typing, missing } = await d.script<{ typing: boolean; missing: number }>(FIELD_COVER, true);
	return typing && missing > 4;
}

/** `open`, in Safari started anew where a keyboard was seen in it (`keepsKeyboardMark`). An installed app has its own. */
export async function openWithoutMark(d: View, url: string) {
	if (!d.core.keyboardSeen || d.app !== d.core.bundle) return d.navigate(`opening ${url}`, () => d.driver.navigateTo(url), url);
	const line = 'Safari was started afresh first: on iOS 26.0 a keyboard opened earlier leaves part of its window missing until it ends';
	console.log(line);
	d.acted.push(line);
	await d.reopenNow(url);
	d.core.afresh++;
}

export async function driverSeesKeys(d: View): Promise<boolean> {
	const seen = await d.driver.isKeyboardShown();
	// Here, not in `keyboardShown`: a fill waits for the keys by this alone (`keysUp`).
	if (seen) d.core.keyboardSeen = true;
	if (seen) d.core.sheetKeys?.driverSees();
	return seen;
}

/** The word of the page in Safari's in-app sheet, asked where the driver has said no (sheetKeys.ts), and said in the report. */
export async function pageHasKeys(d: View): Promise<boolean> {
	const { sheetKeys } = d.core;
	if (!sheetKeys) return false;
	const room = await d.script<TypingRoom>(TYPING_ROOM, true).catch((error: unknown) => {
		if (error instanceof Abandoned || error instanceof DeviceDied) throw error;
		// A page that cannot answer leaves the driver's word as it was.
		return undefined;
	});
	if (!room) return false;
	const { up, said } = sheetKeys.shown(room);
	if (said) {
		console.log(`${d.info.device}: ${said}`);
		d.acted.push(said);
	}
	return up;
}

/**
 * Waits for the on-screen keyboard after a field was pressed. An iPad that shows its keyboard
 * minimized, as the shortcut bar at the bottom (CI, iPadOS 15.5: every field after the first time
 * the keyboard was put away), gets its keys back the way a person brings them up: the bar's
 * keyboard button. A sheet of the system in the keyboard's place (iOS 26.5's "Never Forget a
 * Password Again") is declined and the field pressed again, as a person would. Without the keys, what is on the screen
 * and the simulator's keyboard settings are kept in the results, and the fill fails: nothing is
 * typed around the on-screen keyboard. The time counts from the last press that should bring the keys:
 * the field's, its second one after a sheet was declined, the bar's. On iOS 27.2 declining and pressing
 * again took all of the first press's 20 s, and the keys, there 3 s later, were never looked for (CI run
 * 52672200497).
 */
export async function keysUp(d: View, css: string) {
	const tablet = isTablet(d.core.target);
	let pressed = Date.now();
	// What was pressed for the minimized keyboard, step by step, also where a step failed.
	const steps: string[] = [];
	let raised: string | undefined;
	let answered: string[] | undefined;
	try {
		await until('the software keyboard', 20000, async () => {
			if (await d.driverSeesKeys()) return true;
			if (!answered && Date.now() - pressed > 2000) {
				answered = await d.answer();
				if (answered.length) {
					// Declined, it leaves the field with the page's focus and no keys (rented Mac, iOS 26.5:
					// none in 18 s): a person presses the field again.
					console.log(`${d.info.device} showed no keys: ${answered.join(', ')} stood in their place; ${css} pressed again`);
					await d.press({ css });
					pressed = Date.now();
					return 'pressed';
				}
			}
			if (tablet && !raised && Date.now() - pressed > 3000) {
				raised = await d.raiseKeys(steps);
				if (raised) return 'pressed';
			}
			// Last, once nothing of the system's own stands in the keys' place: that may leave the page less room too.
			return !!answered && d.pageHasKeys();
		});
	} catch (error) {
		if (error instanceof Abandoned || error instanceof DeviceDied) throw error;
		const kept = await d.keyboardEvidence(css).catch((e: unknown) => `its evidence was not kept: ${messageOf(e)}`);
		const after = answered?.length ? `, after ${answered.join(', ')} was declined and the field pressed again` : '';
		throw Error(`${messageOf(error)}${after}${steps.length ? ` (for the minimized keyboard: ${steps.join(', then ')})` : ''}; ${kept}`, { cause: error });
	}
	if (raised) console.log(`${d.info.device} showed its keyboard minimized to the shortcut bar: ${raised} brought the keys up`);
}

/**
 * The minimized keyboard brought back as a person does: the shortcut bar's "Keyboard" button opens
 * a menu (Keyboard Settings…, Minimize, Show Keyboard: CI run 51154186076, iPadOS 15.5), whose
 * "Show Keyboard" brings the keys. The button's press may do nothing: on iPadOS 26.0 the driver tapped
 * its middle, and the film and the tree 12 s later show no menu (CI run 52676678460). It is then
 * pressed once more, as a person would, and said in the report. So may the menu's press: there the driver
 * tapped "Show Keyboard" with the menu 2 s old, and the menu stood on for 40 s, without keys (film of CI run
 * 52752408751); once more, only while the menu still shows it and no keys do. Returns what was done, step by
 * step, or nothing where there is no such bar; `steps` holds it also where a step failed.
 */
export async function raiseKeys(d: View, steps: string[] = []): Promise<string | undefined> {
	const shown = async () => (await ui.displayed(d.native, ui.labelled(['Show Keyboard'])))[0];
	let show = await shown();
	for (const again of show ? [] : [false, true]) {
		const bar = await d.barsKeyboard();
		if (!bar) break;
		if (again) {
			const line = `${d.info.device}: ${bar.label} of the minimized keyboard's bar opened no menu, pressed once more`;
			console.log(line);
			d.acted.push(line);
			d.happened.push({ event: 'pressed-again', why: 'menu' });
		}
		await d.driver.elementClick(bar.id);
		steps.push(bar.label);
		for (const end = Date.now() + BAR_MENU; !show && Date.now() < end; ) {
			await delay(300);
			// A bar whose button brings the keys itself.
			if (await d.driverSeesKeys()) return steps.join(', then ');
			show = await shown();
		}
		if (show) break;
		steps.push(`no menu in ${BAR_MENU / 1000} s`);
	}
	for (const again of show ? [false, true] : []) {
		if (again) {
			const line = `${d.info.device}: "Show Keyboard" of the minimized keyboard's menu did nothing in ${BAR_MENU / 1000} s, the menu still there: pressed once more`;
			console.log(line);
			d.acted.push(line);
			d.happened.push({ event: 'pressed-again', why: 'menu' });
		}
		await d.driver.elementClick(show!);
		steps.push('"Show Keyboard"');
		if (again) break;
		for (const end = Date.now() + BAR_MENU; show && Date.now() < end; ) {
			await delay(300);
			if (await d.driverSeesKeys()) return steps.join(', then ');
			show = await shown();
		}
		// Gone with its press: the keys are on their way, and are waited for.
		if (!show) break;
	}
	return steps.length ? steps.join(', then ') : undefined;
}

/** The minimized keyboard's own button, in the bar at the bottom of the screen; none of the page's. */
export async function barsKeyboard(d: View): Promise<{ id: string; label: string } | undefined> {
	const page = new Set(await ui.find(d.native, '-ios class chain', PAGE_BUTTONS));
	const { height } = await d.native.window();
	for (const id of await ui.displayed(d.native, 'type == "XCUIElementTypeButton" AND (label CONTAINS[c] "keyboard" OR name CONTAINS[c] "keyboard")')) {
		if (page.has(id)) continue;
		const { y } = (await d.driver.getElementRect(id)) as { y: number };
		if (y >= height / 2) return { id, label: `"${(await ui.labelOf(d.native, id)) || 'its keyboard button'}"` };
	}
	return undefined;
}

export async function hideKeyboard(d: View) {
	if (!(await d.keyboardShown())) {
		if (!isTablet(d.core.target) || !(await d.keyboardMinimized())) return;
		await d.script(BLUR, false);
		// Its bar slides out: what still covers the page then is for the page's own checks to tell.
		for (const end = Date.now() + BAR_MENU; Date.now() < end && (await d.script<{ missing: number }>(FIELD_COVER, true)).missing > 4; ) await delay(200);
		return;
	}
	// The iPad's own key that puts the keyboard away, which XCUITest's dismissal presses, left
	// iPadOS 15.5 showing only the shortcut bar for every field after it (CI: the keys came up for the
	// first focused field, WDA pressed the keyboard's last key, and no field brought them up again):
	// on an iPad the field is left instead, as a tap beside it would leave it.
	if (isTablet(d.core.target)) await d.script(BLUR, false);
	// Keys the page alone knows of are left to the last way below: with nothing seen of them, a "Done" on
	// the screen may be the in-app sheet's own, which closes the page.
	if (await d.driverSeesKeys()) await d.driver.hideKeyboard().catch(() => {});
	// Safari's form bar above the keys on iPhone.
	if (await d.driverSeesKeys()) {
		const [done] = await ui.displayed(d.native, ui.labelled(['Done']));
		if (done) await d.driver.elementClick(done);
	}
	// The number pad has no key that puts it away, and Safari 15 with its tab bar at the bottom shows
	// no form bar with Done over it (CI, iOS 15.5, the PIN field): the field is left, as a tap beside
	// it would leave it.
	if (await d.keyboardShown()) await d.script(BLUR, false);
	await until('the keyboard to go down', 20000, async () => !(await d.keyboardShown())).catch(async (error: unknown) => {
		// The browser's lease or session is gone: that is told as it is.
		if (error instanceof Abandoned || error instanceof DeviceDied || died(error)) throw error;
		throw new KeysStayed(`${messageOf(error)}; ${await d.focus()}`, { cause: error });
	});
}

/** What the system says has the keyboard's focus, in words. */
export async function focus(d: View): Promise<string> {
	const [field] = await ui.find(d.native, '-ios predicate string', 'hasKeyboardFocus == true').catch(() => []);
	const label = field && (await ui.labelOf(d.native, field).catch(() => ''));
	return field ? `the focus is on "${label}"` : 'the system names no field with the focus';
}

/**
 * Before a scenario. Keys that do not go down are not the page's: from Safari's start an empty tab stood over the
 * page, its address field with the focus, and each of the job's 430 scenarios failed on it (iPadOS 26.0, CI run
 * 52878852159). The browser is started again, which this scenario does not hide: it fails, the next one has the page.
 * A page whose own field has the focus still took it back itself: that may be the app's fault, and is left unmarked.
 */
export async function keysAway(d: View) {
	const { core } = d;
	try {
		await d.hideKeyboard();
	} catch (error) {
		if (!(error instanceof KeysStayed)) throw error;
		const pages = (await d.script<TypingRoom>(TYPING_ROOM, true).catch(() => undefined))?.typing;
		console.log(`${error.message}: the browser is started again`);
		await d.reopenNow(core.blank);
		if (await d.keyboardShown()) throw new DeviceDied(`${error.message}, nor with the browser started again`, { cause: error });
		const told = `${error.message}: the browser was started again for the next scenario`;
		throw pages ? new KeysStayed(`a field of the page kept the focus: ${told}`, { cause: error }) : new DeviceFault(told, { cause: error });
	}
}

/**
 * What shows where the keyboard should be, kept as `keyboard-<n>.json` and the screen's
 * accessibility tree beside it: the focused field, every keyboard element and the buttons along the
 * bottom of the screen with their frames, and the simulator's keyboard settings. Returns where.
 */
export async function keyboardEvidence(d: View, css: string) {
	const { core } = d;
	const n = ++core.keyboardEvidence;
	await d.toNative();
	const frames = async (predicate: string) => {
		const found: { type: string; label: string; rect: unknown }[] = [];
		for (const id of await ui.displayed(d.native, predicate))
			found.push({
				type: String(await d.driver.getElementAttribute(id, 'type')),
				label: await ui.labelOf(d.native, id),
				rect: await d.driver.getElementRect(id)
			});
		return found;
	};
	const { height } = await d.native.window();
	const bottom = (await frames('type IN {"XCUIElementTypeButton", "XCUIElementTypeKey"}')).filter(
		(e) => (e.rect as { y: number }).y > height * 0.7
	);
	const prefs: Record<string, string> = {};
	for (const domain of ['com.apple.keyboard.preferences', 'com.apple.Preferences', 'com.apple.Accessibility'])
		prefs[domain] = await d.sim()
			.spawnProcess(['defaults', 'read', domain])
			.then((r) => r.stdout, (e: unknown) => `unread: ${messageOf(e)}`);
	const file = join(core.results, `keyboard-${n}.json`);
	await writeFile(
		file,
		JSON.stringify(
			{
				field: css,
				at: new Date().toISOString(),
				focused: await frames('hasKeyboardFocus == true'),
				keyboards: await frames('type == "XCUIElementTypeKeyboard"'),
				bottom: bottom.slice(0, 40),
				prefs
			},
			null,
			'\t'
		)
	);
	await writeFile(join(core.results, `keyboard-${n}.xml`), await d.driver.getPageSource());
	return `what showed instead is in ${file}`;
}
