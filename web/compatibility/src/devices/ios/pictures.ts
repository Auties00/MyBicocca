// Pictures for the suite: the page's visible part, the screen with the page's place on it, and a control looked for on the
// screen as it is.
import { timed, wait as delay } from './timing.ts';
import { leaseSignal } from '../../core/lease.ts';
import { PLACE_MARK, TARGET } from '../../page/contract.ts';
import type { Inspected } from '../../page/inspect.ts';
import { allOneColour } from '../picture/oneColour.ts';
import { findMarkers, markerBlobs, markersGone } from '../picture/markers.ts';
import { cut } from '../picture/picture.ts';
import { Frame } from './frame.ts';
import type { View } from './view.ts';
import { marksPlace, viewportBox } from './geometry.ts';
import { parseVersion } from './versions.ts';

/** Pictures taken anew, at most, of a screen all one colour before the placing marks are drawn over it. */
const BLANK_LOOKS = 5;

export function screenshot(d: View, of: 'viewport' | 'screen') {
	return d.guard('screenshot', async () => {
		if (of === 'screen') return (await d.frame()).png();
		const viewport = await d.viewport();
		const { frame, bars, webView } = await d.screenPoints();
		if (!webView) throw Error('No web view on the screen');
		const { box, pixelsPerCss } = viewportBox(webView, bars, viewport, frame.scale, frame.size);
		// At the page's own device pixel ratio, Page Zoom or not.
		const ratio = viewport.devicePixelRatio;
		const size =
			Math.abs(pixelsPerCss - ratio) > 0.01 * ratio
				? { width: Math.round(viewport.visual.width * ratio), height: Math.round(viewport.visual.height * ratio) }
				: undefined;
		return cut(await frame.picture(), box, size);
	});
}

/**
 * A screen picture and where the page is in it (Device.pagePlace): the picture first, then the marks the
 * page draws, looked for in the simulator's screenshots and taken away again. In that order, as drawing
 * the marks makes the browser paint anew: a page that stays blank until something does would be pictured
 * cured. Safari 26's page runs under its bars, so neither the bars nor the web view say where it starts
 * (wave 4, run 52150353281: a picture's lines judged 53 to 55 pt above their text).
 */
export function pagePlace(d: View) {
	return d.guard('screenshot', async () => {
		const viewport = await d.viewport();
		let { frame, bars } = await d.screenPoints();
		// A page still to be drawn is waited for before the marks: once they are drawn, nobody can say whether it
		// would have drawn itself (the first page after Safari starts, iPadOS 18.6, CI run 52745074293). Pictures
		// alone while waiting, the bars read again after; and once only for a document that stayed one colour
		// through a whole wait (one so by design, or one only the marks bring out): its later looks go on at once.
		// The document by its token and its address: a page reloaded is another, and so is one the app moved to.
		const blank = async (shot: Frame) => allOneColour(await shot.picture(), bars.top * frame.scale, frame.size.height - bars.bottom * frame.scale);
		const { url, token } = await d.doc();
		const shown = `${token} ${url}`;
		let waited = 0;
		if (d.stayedBlank !== shown) {
			let shot = frame;
			while (waited < BLANK_LOOKS && (await blank(shot))) {
				waited++;
				await delay(300);
				shot = await d.frame();
			}
			if (waited) ({ frame, bars } = await d.screenPoints());
			d.stayedBlank = waited === BLANK_LOOKS && (await blank(frame)) ? shown : undefined;
		}
		// The last picture before the marks is the one judged. The bars took a second to read: a picture of the app's
		// placeholders, whose text came by itself in that second, was blamed on the marks (iOS 26.0, CI run 53185750960).
		frame = await d.frame();
		const at = await d.call('placeMarks', []);
		let found: ReturnType<typeof marksPlace>;
		try {
			// Screenshots can lag the renderer by a few frames.
			for (let look = 0; look < 5 && !found; look++) {
				if (look) await delay(300);
				const picture = await (await d.frame()).picture();
				found = marksPlace(await timed('markers', () => markerBlobs(picture)), at);
			}
		} finally {
			if (!leaseSignal()?.aborted) await d.call('erase', []);
		}
		// The marks of a look before, still on a screen that lags the page: they would count as text drawn.
		const stale = marksPlace(markerBlobs(await frame.picture()), at);
		if (!found || stale) return { png: await frame.png(), waited };
		const { left, top, scale } = found;
		const place = {
			left,
			top,
			scale,
			shownTop: Math.max(top, bars.top * frame.scale),
			shownBottom: Math.min(top + viewport.visual.height * scale, frame.size.height - bars.bottom * frame.scale)
		};
		// No mark left where one showed, as the screen can lag the page: the next picture would count it as drawn.
		const marks = at.map((p) => ({ at: { x: left + p.x * scale, y: top + p.y * scale }, radius: 2 * PLACE_MARK * scale }));
		for (let look = 0; look < 5; look++) {
			if (look) await delay(300);
			const picture = await (await d.frame()).picture();
			if (marks.every((near) => markersGone(picture, near))) return { png: await frame.png(), waited, place };
		}
		throw Error('the placing marks stayed on the screen after they were erased');
	});
}

/**
 * On iOS 15, a control the page places outside its visible part by Safari's offset alone
 * (`offsetAlone`) is looked for on the screen as it is, the keyboard left where it is: marks the
 * screen shows are the visible part's, whatever Safari says, and the page's word is then put
 * right, as the log says. A control the screen does not show stays outside.
 */
export async function onScreen(d: View, selector: string | undefined, found: Inspected): Promise<Inspected> {
	if (!selector || parseVersion(d.core.sim.version).major > 15 || !offsetAlone(found)) return found;
	if (!(await drawnNow(d, { css: selector }))) return found;
	console.log(`${selector}: outside the visible part only by Safari's offset (${found.top} px), and drawn on the screen: in view`);
	return { ...found, violation: undefined };
}

/**
 * Whether the control's marks show on the screen as it is now: marked in place, not through `seek`,
 * which scrolls a control it finds out of reach (by the same wrong offset), and no keyboard put away.
 */
async function drawnNow(d: View, what: { css: string }) {
	const marked = await d.script<boolean>(
		`for (const e of document.querySelectorAll('[${TARGET}]')) e.removeAttribute('${TARGET}');
const e = document.querySelector(arguments[0]);
if (!e) return false;
e.setAttribute('${TARGET}', '');
return true;`,
		false,
		what.css
	);
	if (!marked) return false;
	await d.call('paint', [true]);
	try {
		for (let look = 0; look < 3; look++) {
			if (look) await delay(300);
			const picture = await (await d.frame()).picture();
			if ((await timed('markers', () => findMarkers(picture))).kind === 'found') return true;
		}
		return false;
	} finally {
		if (!leaseSignal()?.aborted) await d.call('erase', []);
	}
}

/**
 * iOS 15's Safari gives the visible part a wrong offset while the keyboard is up: 133.5 and 203 px
 * down the page, where the screen showed the PIN field whole above the keys, the height right to the
 * half pixel (CI run 51320866412, iOS 15.5: "keyboard covering part of the page", "turning while
 * typing"). Whether a control the page places outside its visible part is outside by that offset
 * alone: inside, were the offset 0, with the width and height the page gives.
 */
export function offsetAlone(found: Pick<Inspected, 'violation' | 'left' | 'top' | 'width' | 'height' | 'rect'>) {
	if (found.violation !== 'Control outside visible viewport' || !found.rect || !(found.top > 1)) return false;
	const [left, top, right, bottom] = found.rect;
	return top >= -1 && bottom <= found.height + 1 && left >= found.left - 1 && right <= found.left + found.width + 1;
}
