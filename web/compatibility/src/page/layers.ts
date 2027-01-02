// What lies open over the page, its parts and its buttons, and the sheet over the map.
import { type Control, pause, POPOVERS, popped, topLayer, viewport, visibleOffset } from './dom.ts';

/** How many layers are open, one above the other. */
export const depth = () =>
	document.querySelectorAll('dialog[open]').length +
	[...document.querySelectorAll(POPOVERS)].filter(popped).length;

/** What layer is open on top. */
export const layer = (): 'dialog' | 'popover' | null => topLayer()?.kind ?? null;

/** Opens the sheet a phone shows half open over the map and the month. False when there is none. */
export function openSheet(): boolean {
	const handle = document.querySelector<HTMLElement>('.sheet button.handle[aria-expanded="false"]');
	if (!handle?.getBoundingClientRect().width) return false;
	handle.click();
	return true;
}

export function closeSheet(): void {
	document.querySelector<HTMLElement>('.sheet button.handle')?.click();
}

/**
 * Whether the sheet over the map is raised to the top and has got there: on its way up its list's end is still
 * below the window. A scroll of the box round it counts against it: Chrome kept one that showed a row of the
 * lowered sheet, and the sheet seemed to stand at the top at once.
 */
export function sheetRaised(): boolean {
	const sheet = document.querySelector('.sheet button.handle[aria-expanded="true"]')?.closest('.sheet');
	const box = sheet?.parentElement;
	return !!box && sheet!.getBoundingClientRect().bottom + box.scrollTop <= box.getBoundingClientRect().bottom + 1;
}

/**
 * Draws the map's sheet down by its handle to its lowest place, as a finger does that rests before it lets go: a
 * flick lowers it by one place only. The click it ends in counts for nothing.
 */
export async function lowerSheet(): Promise<void> {
	const handle = document.querySelector<HTMLElement>('.sheet button.handle')!;
	const { left, top } = handle.getBoundingClientRect();
	const at = (type: string, clientY: number) =>
		handle.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, clientX: left + 1, clientY }));
	at('pointerdown', top);
	at('pointermove', top + 2 * innerHeight);
	await pause(60);
	at('pointermove', top + 2 * innerHeight);
	at('pointerup', top + 2 * innerHeight);
	handle.click();
}

/**
 * Marks the control nearest the bottom of the top dialog or menu, the one a browser bar would cover,
 * and returns the selector to seek it by; null when there is none. A menu's is looked for too: one that
 * opened invisible is open for the page all the same (Safari 26.0, rented Mac, 25 Dec 2026).
 */
export function lowest(): string | null {
	document.querySelector('[data-ci-lowest]')?.removeAttribute('data-ci-lowest');
	const top = topLayer();
	if (!top) return null;
	const bottom = visibleOffset(visualViewport, { x: scrollX, y: scrollY }).top + (visualViewport?.height ?? innerHeight);
	const controls = [...top.element.querySelectorAll<Control>('button, a[href]')].filter((e) => {
		const r = e.getBoundingClientRect();
		return !e.disabled && r.width > 24 && r.height > 24 && r.top > 0 && r.bottom <= bottom;
	});
	controls.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
	if (!controls.length) return null;
	controls[0].setAttribute('data-ci-lowest', '');
	return '[data-ci-lowest]';
}

/**
 * Whether the element shows whole: no edge clipped by a box that scrolls, nor covered, nor, on a page the
 * browser zoomed, outside the part of it that shows. Looked at in the middle of each edge, since a rounded
 * button's corners are not its own.
 */
function whole(e: Element) {
	const r = e.getBoundingClientRect();
	if (r.width < 4 || r.height < 4) return false;
	const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
	const edges = [
		[x, r.top + 2],
		[x, r.bottom - 2],
		[r.left + 2, y],
		[r.right - 2, y]
	];
	const part = zoomedPart();
	return edges.every(([x, y]) => {
		if (part && (x < part.left || x > part.left + part.width || y < part.top || y > part.top + part.height)) return false;
		const hit = document.elementFromPoint(x, y);
		return !!hit && e.contains(hit);
	});
}

/**
 * What shows of a page zoomed away from the scale its viewport asked for, in the coordinates of client
 * rects; null at that scale, where the window shows all of it (within 0.02, as audit.ts looks). Firefox
 * zooms to a field it gives the keys to and stays so after the keys go while the field keeps its focus:
 * the check-in dialog's code field on a phone with large text, 221 of its 320 pixels shown at 72,131,
 * its close button cut by the top of the screen and Cancel in plain view (android-29-phone-firefox-3,
 * CI run 52734021486).
 */
function zoomedPart(): { left: number; top: number; width: number; height: number } | null {
	if (!window.visualViewport) return null;
	const content = document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '';
	const asked = Number(/initial-scale=([\d.]+)/.exec(content)?.[1] ?? 1);
	const { visual } = viewport();
	if (Math.abs(visual.scale - asked) <= 0.02) return null;
	return { left: visual.offsetLeft, top: visual.offsetTop, width: visual.width, height: visual.height };
}

/**
 * Marks the button that closes the top dialog (close, cancel, in either language) and returns the
 * selector to seek it by; null when there is none. Of several, the one in sight, as a person picks:
 * in a low window a dialog's title and close button scroll with its form, and the dialog opens
 * scrolled to its first field, the close button half out of sight above it and Cancel in plain view
 * (Firefox on a phone on its side, CI's landscape configurations), or Firefox zoomed to that field. Not Cancel
 * where the dialog can go back: there it leads to the page before in the same sheet, which stays open (importing a
 * calendar, the window 209 px high, CI run 52878852159).
 */
export function closer(): string | null {
	document.querySelector('[data-ci-closer]')?.removeAttribute('data-ci-closer');
	const top = topLayer();
	if (top?.kind !== 'dialog') return null;
	const buttons = [...top.element.querySelectorAll('button')].filter((e) =>
		/^(chiudi|annulla|close|cancel)/i.test((e.getAttribute('aria-label') ?? e.textContent ?? '').trim())
	);
	const named = (e: Element) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim();
	const goesBack = [...top.element.querySelectorAll('button')].some((e) => /^(indietro|back)$/i.test(named(e)));
	const closing = goesBack ? buttons.filter((e) => /^(chiudi|close)/i.test(named(e))) : [];
	const from = closing.length ? closing : buttons;
	const button = from.find(whole) ?? from[0];
	if (!button) return null;
	button.setAttribute('data-ci-closer', '');
	return '[data-ci-closer]';
}

/**
 * Where the part of the page on the screen begins for the open dialog. Where that doesn't follow Firefox's
 * zoom, it stands in the middle between `--vv-top` and `--vv-bottom`, which the app is told in whole pixels
 * and Firefox may put at any fraction of one (302 for 301.5 before the turns, 185 for 185.47 after: a tablet
 * with Android 10, CI run 51964810772): from there it stands where it stood, to the hundredth. Told a pixel
 * or more beside it, the dialog is misplaced, and that counts.
 * Only for a dialog in the middle of what shows, as the PIN dialog: a sheet stands at the lower edge.
 */
function partTop(dialog: Element | null, seen: VisualViewport): number {
	const root = document.documentElement.style;
	const [above, under] = ['--vv-top', '--vv-bottom'].map((name) => parseFloat(root.getPropertyValue(name)));
	const told = (above - under + innerHeight - seen.height) / 2;
	const follows = dialog?.hasAttribute('data-zoomed');
	return !follows && Math.abs(told - seen.offsetTop) < 1 ? told : seen.offsetTop;
}

/** What `dialogPlaces` tells of the open dialog. */
export interface DialogPlaces {
	/** x, y, width and height of the dialog and of each of its parts, to the hundredth of a pixel. */
	parts: [x: string, y: string, width: string, height: string][];
	/** How it fits the window, and where the page and everything in it is scrolled. */
	state: (string | number | boolean | null)[];
	/** Whether the places are those within the part Firefox shows of a page it enlarged. */
	enlarged: boolean;
}

/**
 * Where the open dialog's parts are, to the hundredth of a pixel, how it fits the window and where
 * everything is scrolled: equal before and after turning when the dialog came back as it was. Where
 * Firefox enlarged the page and shows only a part of it, the places are those within that part, and
 * `enlarged` says so: Firefox moves the part as it likes, the dialog follows it (`--visible-left`,
 * `--visible-top`), and on the screen it stands where it stood. In Firefox before 125 the app lets title and
 * form go on scrolling together, once they had to, until the dialog closes (its Dialog.svelte's
 * `keepsPictures`): that alone is no change there, and that it stays so is its own test's to hold.
 */
export function dialogPlaces(): DialogPlaces {
	const dialog = document.querySelector('dialog[open]');
	const seen = window.visualViewport;
	const enlarged =
		'mozInnerScreenX' in window && !!seen && seen.width < document.documentElement.clientWidth - 1;
	const from = enlarged ? { x: seen.offsetLeft, y: partTop(dialog, seen) } : { x: 0, y: 0 };
	// A style set and taken back leaves the attribute there, empty.
	const style = dialog?.getAttribute('style') || null;
	const goesOn = CSS.supports('-moz-appearance', 'none') && !CSS.supports('content-visibility', 'auto');
	const parts = [
		...document.querySelectorAll('dialog[open], dialog[open] :is(h2, label, input, button)')
	].map((e) => {
		const r = e.getBoundingClientRect();
		return [(r.x - from.x).toFixed(2), (r.y - from.y).toFixed(2), r.width.toFixed(2), r.height.toFixed(2)] satisfies DialogPlaces['parts'][number];
	});
	const state = [
		enlarged && style ? style.replace(/--visible-(left|top): [^;]*;\s*/g, '') : style,
		dialog?.hasAttribute('data-compact') ?? false,
		goesOn ? 'either' : (dialog?.hasAttribute('data-head-scrolls') ?? false),
		dialog?.hasAttribute('data-tiny') ?? false,
		scrollX,
		scrollY,
		...[...(dialog?.querySelectorAll('*') ?? [])].map((e) => e.scrollTop)
	];
	return { parts, state, enlarged };
}

/** A box in CSS pixels, within the window, and the largest radius of its corners. */
export interface Rounded {
	left: number;
	top: number;
	right: number;
	bottom: number;
	radius: number;
}

/**
 * What stands over the page while a dialog is open (the dialog, the app's top bar and its tab bar),
 * and where every element of the page is that is drawn and at rest, to the hundredth of a pixel. Two
 * kinds are left out: what is not drawn (the app's loading bar, at opacity 0), and what an animation
 * without an end moves, itself or around it (the previews in the settings). One that ends counts.
 */
export function standing(): { over: Rounded[]; dialog: boolean; places: string } {
	const shown = (css: string) => [...document.querySelectorAll(css)].filter((e) => e.getBoundingClientRect().width > 0);
	const dialogs = shown('dialog[open]');
	const over = [...dialogs, ...shown('[data-shell-topbar], [data-shell-tabbar]')].map((e) => {
		const { left, top, right, bottom } = e.getBoundingClientRect();
		const style = getComputedStyle(e);
		const corners = [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomLeftRadius, style.borderBottomRightRadius];
		const most = Math.min(right - left, bottom - top) / 2;
		return { left, top, right, bottom, radius: Math.min(most, Math.max(...corners.map((c) => parseFloat(c) || 0))) };
	});
	const endless = new Set<Element | null>();
	for (const { effect } of document.getAnimations?.() ?? []) {
		if (!(effect instanceof KeyframeEffect) || effect.pseudoElement) continue;
		if (effect.getComputedTiming().endTime === Infinity) endless.add(effect.target);
	}
	const restless = (e: Element | null): boolean => !!e && (endless.has(e) || restless(e.parentElement));
	const drawn = [...document.body.querySelectorAll('*')].filter(
		(e) => (e.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true) && !restless(e)
	);
	const places = drawn.map((e) => {
		const r = e.getBoundingClientRect();
		return [r.x, r.y, r.width, r.height].map((n) => n.toFixed(2)).join();
	});
	return { over, dialog: dialogs.length > 0, places: places.join(' ') };
}
