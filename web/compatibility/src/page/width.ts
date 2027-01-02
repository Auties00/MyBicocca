// What the layout audit says of the page's width, and of what lies off the screen's side (audit.ts).
import { CONTROLS, describe, overflow, POPOVERS, popped, shown } from './dom.ts';
import { asksDesktop } from './features.ts';
import type { AuditFinding, Edges } from './findings.ts';

/** The page wider than its window. */
export function sideways(): AuditFinding | undefined {
	const wide = overflow();
	if (!wide) return undefined;
	return { rule: 'overflow', width: wide.scrollWidth, window: wide.clientWidth, at: wide.wide ? describe(wide.wide) : undefined };
}

/**
 * The page laid out wider than the screen shows it, at the scale the page asked for: its right part is
 * then a pan away, closers and footer buttons included. A page zoomed by the person or by the browser
 * (Firefox zooms to a field) shows part of itself by nature, so only a scale within 0.02 of the
 * viewport's own initial-scale counts (31-phone-firefox-1 and 29-phone-chrome-1 in CI: "width=569,
 * initial-scale=0.975" with 450 pixels shown, and every press there found no marker).
 *
 * Not so the desktop site of Firefox for Android, which it asks for on its own on a large screen (a tablet, an
 * unfolded foldable) and on a phone where the person does: it lays the page out DESKTOP_WIDTH wide whatever the viewport asks, fits it to the screen,
 * and zooms to a field the person types in, to scale 1 there, which the viewport asks for too (846 of 980
 * shown, android-35-foldable-firefox-3, CI run 51976516744). There an open dialog and its buttons are
 * judged against what the screen shows instead, and the zoom is said as a note (`desktop-site-zoomed`).
 */
export function widerThanShown(): AuditFinding[] {
	const vv = window.visualViewport;
	if (!vv) return [];
	const content = document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '';
	const asked = Number(/initial-scale=([\d.]+)/.exec(content)?.[1] ?? 1);
	if (Math.abs(vv.scale - asked) > 0.02) return [];
	// What the screen shows, in the page's pixels at the scale the page asked for: within the 0.02 above,
	// the scale may still differ a little from it (the app accepts that after a field is left).
	const laid = document.documentElement.clientWidth;
	const shown = (vv.width * vv.scale) / asked;
	// All of it on the screen now is no pan away either: a tablet's desktop site at text 300 %, 980 / 3 px wide, is
	// fitted by Firefox at 0.612, a little under the 0.625 the app asks for (android-30-tablet-firefox-1, CI run 53017330283).
	if (laid - Math.max(shown, vv.width) <= 2) return [];
	const numbers = { away: Math.round(laid - shown), laid, scale: Number(vv.scale.toFixed(3)), shown: Math.round(shown), asked };
	return desktopSite(laid) ? [{ rule: 'desktop-site-zoomed', ...numbers }, ...outsideShown(vv)] : [{ rule: 'wider-than-shown', ...numbers }];
}

/** The width Firefox lays the desktop site out at, whatever the viewport asks, before its zoom for the system's text size. */
const DESKTOP_WIDTH = 980;

/**
 * Whether this is the desktop site of Firefox for Android: Firefox, a touch screen, a user agent that
 * names neither Android nor a phone, and the page laid out as wide as Firefox lays that site out.
 */
export function desktopSite(laid: number): boolean {
	return /Firefox\//.test(navigator.userAgent) && asksDesktop() && navigator.maxTouchPoints > 0 && desktopWidth(laid);
}

/**
 * Whether `laid` is DESKTOP_WIDTH divided by a zoom Firefox can have (its Document::GetViewportInfo): it zooms
 * by the system's text size, and a screen pixel is a whole number of sixtieths of a CSS px with the zoom and
 * without. So a phone's page is 1143 px wide with the text at 85 % (980 x 35/30, a pixel ratio of 60/35), 871
 * at 115 % (980 x 16/18), an unfolded foldable's 1150 at 85 % (980 x 27/23; CI run 52878852159). The zoom
 * is taken from 0.8 to 3: Android's text sizes go from 85 to 200 %, and the suite sets up to 300 %;
 * `zoomed` is rounded, so 3 times it may miss that by half a sixtieth (440 dpi: 22 against 7).
 */
function desktopWidth(laid: number): boolean {
	const zoomed = Math.round(60 / devicePixelRatio);
	const plain = Math.round((DESKTOP_WIDTH * zoomed) / laid);
	return plain >= 0.8 * zoomed && plain <= 3 * (zoomed + 0.5) && Math.abs((DESKTOP_WIDTH * zoomed) / plain - laid) <= 1;
}

/**
 * The open dialogs and popovers (a menu, a select's list) not wholly inside what the screen shows (`vv`,
 * in the window's pixels), and their buttons not wholly inside it across: how far a dialog body scrolls
 * is judged by its own check.
 */
function outsideShown(vv: VisualViewport): AuditFinding[] {
	const left = vv.offsetLeft;
	const top = vv.offsetTop;
	const right = left + vv.width;
	const bottom = top + vv.height;
	const whole = (r: Edges): Edges => ({ left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) });
	const seen = whole({ left, right, top, bottom });
	const out: AuditFinding[] = [];
	const open = [...document.querySelectorAll('dialog[open]'), ...[...document.querySelectorAll(POPOVERS)].filter(popped)];
	for (const dialog of open) {
		if (!shown(dialog)) continue;
		const r = dialog.getBoundingClientRect();
		if (r.left < left - 2 || r.right > right + 2 || r.top < top - 2 || r.bottom > bottom + 2)
			out.push({ rule: 'off-screen', what: dialog.matches('dialog') ? 'dialog' : 'popover', at: describe(dialog), edges: whole(r), seen });
		for (const e of dialog.querySelectorAll(CONTROLS)) {
			if (!shown(e)) continue;
			const c = e.getBoundingClientRect();
			if (c.width > 0 && (c.left < left - 2 || c.right > right + 2))
				out.push({ rule: 'off-screen', what: 'button', at: describe(e), edges: whole(c), seen });
		}
	}
	return out;
}
