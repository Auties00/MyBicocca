// Native input in a desktop browser's window: presses, keys, typing and swipes as WebDriver actions,
// at the centre `seek` gives. With a window on the screen a control is also proven drawn where it
// can be pressed: its marker pixels are found in a still of the screen (devices/native.ts).
import { setTimeout as delay } from 'node:timers/promises';
import type { Sought } from '../../page/contract.ts';
import type { PageApi } from '../../page/index.ts';
import { STILL_BEFORE } from '../clicked.ts';
import { describeControl, NotPressable, type Point } from '../device.ts';
import { findMarkers, type Markers } from '../picture/markers.ts';
import { decode } from '../picture/picture.ts';
import type { Engine } from './capabilities.ts';
import { sizeText } from './display.ts';
import { screenMayBeFilmed } from './film.ts';
import { checkpoint } from '../../core/lease.ts';
import { movedFrom, unanswered } from './safariDriver.ts';
import { elementId } from './scripts.ts';
import type { BrowserSettings, Viewport } from './settings.ts';

type Session = WebdriverIO.Browser;

/** What input needs of a window of the browser. */
export interface InputWindow {
	readonly engine: Engine;
	readonly headless: boolean;
	/** The system's display scaling the target asks for. */
	readonly scale: number;
	/** Whether this is a window beside the page's, in the same browser (an app window, an opened tab). */
	readonly isWindowOfOwner: boolean;
	/** This window's handle at the driver. */
	readonly handle: string;
	readonly viewport?: Viewport;
	readonly settings: BrowserSettings;
	/** Where the viewport starts in the window, in CSS pixels: the browser's bars, measured at start and again as the window is sized for a viewport (settings.ts). */
	readonly viewportOffset: { left: number; top: number };
	/** The session, with this window the current one. */
	on(): Promise<Session>;
	callPage(name: keyof PageApi, args: unknown[]): Promise<unknown>;
	/** Notes the browser's windows before an action: a window that comes after it is the one it opened. */
	snapshotWindows(): Promise<void>;
	screenshot(of: 'viewport' | 'screen'): Promise<Buffer>;
	/** The page's real height in the window (a viewport emulated or not): settings.ts' `shownHeight`. */
	shownHeight?(): Promise<number>;
	/** The windows of other programs over this one, as text (desktop.ts). */
	overIt?(): Promise<string[]>;
}

/**
 * Where the viewport starts in the screen still, found exactly: a control's markers where `locate`
 * found them, less its centre in the page. Valid while the bars and the viewport are those it was
 * found with (each measuring of the bars gives a new object). The middle mark is the centre only on a
 * control not marked in a free stretch of its own (page/place.ts `freeStretch`, a tall one under a
 * fixed part): `locate` finds only the PIN dialog's controls, none of them tall.
 */
const placed = new WeakMap<object, { bars: object; viewport: object | undefined; x: number; y: number; scale: number }>();

/** The marked control's centre in CSS pixels of the viewport, after `seek` found it. */
async function seekCentre(w: InputWindow, what: { css: string; text?: string }) {
	const sought = (await w.callPage('seek', [what])) as Sought;
	if (sought === 'missing') {
		// What matches but cannot be pressed, and why: kept before the reason, which callers match.
		const why = (await w.callPage('unseen', [what]).catch(() => '')) as string;
		throw new NotPressable(`${describeControl(what)}${why ? ` (${why})` : ''}: missing`, 'missing', why);
	}
	if (sought !== 'found') throw new NotPressable(`${describeControl(what)}: ${String(sought)}`, sought);
	const target = (await w.callPage('target', [])) as Awaited<ReturnType<PageApi['target']>>;
	if (!target) throw new NotPressable(`${describeControl(what)}: found, then no longer marked`, 'gone');
	return {
		x: target.rect.x + target.rect.width / 2,
		y: target.rect.y + target.rect.height / 2,
		ratio: target.viewport.devicePixelRatio
	};
}

/**
 * Where the viewport's pixels are in a `screen` still. Headless, the still is the viewport itself
 * (scale 0: the page's own ratio). With a window, the still is the window, and the viewport (real
 * or emulated) starts below the browser's bars, as last measured (at start, and as the window was
 * sized for its viewport: settings.ts).
 */
function screenOffset(w: InputWindow): { x: number; y: number; scale: number } {
	if (w.headless) return { x: 0, y: 0, scale: 0 };
	return { x: w.viewportOffset.left * w.scale, y: w.viewportOffset.top * w.scale, scale: w.scale };
}

/**
 * Finds the control and proves it is drawn: headless, at the centre `seek` gives; with a window,
 * where its marker pixels are found in a still of the screen.
 */
export async function locate(w: InputWindow, what: { css: string; text?: string }): Promise<Point> {
	const centre = await seekCentre(w, what);
	const offset = screenOffset(w);
	const scale = offset.scale || centre.ratio;
	const predicted = {
		x: Math.round(offset.x + centre.x * scale),
		y: Math.round(offset.y + centre.y * scale)
	};
	// Proven on the screen only where it may be pictured (film.ts): elsewhere, as headless, at the centre.
	if (w.headless || !screenMayBeFilmed()) return predicted;
	await w.callPage('paint', []);
	try {
		const look = async () => findMarkers(await decode(await w.screenshot('screen')), { at: predicted, radius: 80 });
		let found = await look();
		if (found.kind === 'missing') {
			const from = Date.now();
			const later = await lookAgain(look, 1000);
			if (later.kind === 'found') console.log(`::warning title=Drawn late::${describeControl(what)} was not on the screen at the first look, and was ${Date.now() - from} ms later`);
			found = later;
		}
		if (found.kind === 'covered' && pointer(w) === 'mouse') {
			const from = Date.now();
			const freed = await mouseAway(w, look).catch(() => found);
			if (freed.kind === 'found') {
				// Said, since what covered it may have been the page's own and just leaving.
				console.log(`::warning title=Mouse moved away::${describeControl(what)} was covered (${JSON.stringify(found)}), and drawn whole ${Date.now() - from} ms after the mouse left`);
				found = freed;
			}
		}
		if (found.kind === 'found') {
			placed.set(w, {
				bars: w.viewportOffset,
				viewport: w.viewport,
				x: found.at.x - centre.x * scale,
				y: found.at.y - centre.y * scale,
				scale
			});
			return found.at;
		}
		const over = (await w.overIt?.().catch(() => [])) ?? [];
		const why = over.length ? `over the browser lies ${over.join('; ')}` : await clipped(w);
		throw Error(
			`${describeControl(what)} is not drawn where it can be pressed: ${why ? why + ': ' : ''}${JSON.stringify(found)}`
		);
	} finally {
		await w.callPage('erase', []).catch(() => {});
	}
}

/**
 * What `look` finds with the mouse in the page's corner, where nothing is: a mouse still resting on a link, as the
 * press before left it, has Firefox write the link's address over the page's bottom edge, and it lay over the lowest
 * marker of a sheet's last button (Windows Server 2022, CI run 52878852159).
 */
async function mouseAway(w: InputWindow, look: () => Promise<Markers>): Promise<Markers> {
	await (await w.on()).performActions([
		{
			type: 'pointer',
			id: 'press-mouse',
			parameters: { pointerType: 'mouse' },
			actions: [{ type: 'pointerMove', duration: 0, origin: 'viewport', x: 1, y: 1 }]
		}
	]);
	return lookAgain(look, 2000);
}

/**
 * Looks until the markers are found, for `ms` at most. A screen can show late what the page has drawn: Firefox on
 * macOS 15 had a dialog's button marked, and the one still taken right then showed it without (CI run 52878852159).
 */
async function lookAgain(look: () => Promise<Markers>, ms: number): Promise<Markers> {
	for (const end = Date.now() + ms; ; ) {
		await delay(200);
		const found = await look();
		if (found.kind === 'found' || Date.now() >= end) return found;
	}
}

/**
 * Why the viewport is not all on the screen, when it is not: its window shows less of it below the
 * bars than the page lays out, the screen's room too small for the window to grow to it (settings.ts).
 */
export async function clipped(w: InputWindow): Promise<string | undefined> {
	if (!w.viewport) return undefined;
	const shown = w.settings.zoomed(w.viewport);
	const rect = await (await w.on()).getWindowRect();
	const bars = w.viewportOffset;
	const page = {
		width: Math.floor(rect.width - 2 * bars.left),
		height: Math.floor(rect.height - bars.top - bars.left)
	};
	// A bar the browser put over the page after the window was sized (later than a start waits for
	// one) takes some of the height the bars measured then would leave: read, and named.
	const real = w.shownHeight && Math.floor(await w.shownHeight());
	if (real !== undefined && real + 1 < page.height && shown.height > real + 1)
		return `the ${sizeText(shown)} viewport is not all on the screen: a bar came over the page after its ${sizeText(rect)} window was sized for it (the bars above the page ${bars.top} CSS pixels high then, ${rect.height - real - bars.left} now), and the window shows ${page.width}×${real} of it`;
	if (shown.width <= page.width + 1 && shown.height <= page.height + 1) return undefined;
	const room = w.settings.room;
	return `the ${sizeText(shown)} viewport is not all on the screen: its ${sizeText(rect)} window${
		room ? `, as large as the screen's ${sizeText(room)} besides the taskbar lets it be,` : ''
	} shows ${sizeText(page)} of it below the browser's bars (${bars.left} and ${bars.top})`;
}

function pointer(w: InputWindow): 'mouse' | 'touch' {
	return w.settings.current.pointer === 'coarse' && w.engine === 'chromium' ? 'touch' : 'mouse';
}

async function tap(w: InputWindow, x: number, y: number) {
	await w.snapshotWindows();
	const s = await w.on();
	// safaridriver may say "unknown error" for a press that took the page elsewhere, or that closed the tab the
	// page opened (E-Learning's sign-in): done only if it did.
	const from = w.engine === 'safari' ? await s.getUrl() : undefined;
	// With no window left at all it is the browser that went.
	const gone = async () => {
		if (!w.isWindowOfOwner) return false;
		const open = await s.getWindowHandles();
		return open.length > 0 && !open.includes(w.handle);
	};
	const place = async () => ((await gone()) ? 'nowhere: its tab closed' : s.getUrl());
	await s.performActions([
		{
			type: 'pointer',
			// Each kind of its own: a source not released keeps its kind, and one asked for another is refused.
			id: `press-${pointer(w)}`,
			parameters: { pointerType: pointer(w) },
			actions: [
				{ type: 'pointerMove', duration: 0, origin: 'viewport', x: Math.round(x), y: Math.round(y) },
				{ type: 'pointerDown', button: 0 },
				{ type: 'pause', duration: 50 },
				{ type: 'pointerUp', button: 0 }
			]
		}
	]).catch(async (error: unknown) => {
		// Firefox 140's driver is still at the press as the tab it closes goes (CI run 52150353281).
		if (w.engine === 'firefox' && /BrowsingContext does no longer exist/i.test(String(error)) && (await gone().catch(() => false))) return;
		if (from === undefined || !unanswered(error)) throw error;
		const to = await movedFrom(place, from, 10_000);
		if (to === undefined) throw error;
		console.log(`The press: safaridriver said "unknown error", and the page went from ${from} to ${to}`);
	});
	// Not in a tab the page opened: it may have closed itself on the press (a sign-in handing back its session), and
	// Chrome 133's driver is gone after a release there (CI run 52878852159). The pointer is up already.
	if (!w.isWindowOfOwner) await s.releaseActions();
}

/** How long a page may go on scrolling before it is pressed as it is. */
const REST_LIMIT = 5000;

/**
 * The control's centre once nothing in the page has scrolled for STILL_BEFORE ms: a person waits for the end of
 * a glide to a part of the page. Two equal looks do not tell it: CoffeecApp's stood at 18 px for 273 ms without a
 * frame, was at its end, 88 px, in the next, and the press went where the button had been (Chrome 109, CI run
 * 52857195632). `scrollend` would, but came with Chrome 114.
 */
async function restingCentre(w: InputWindow, what: { css: string; text?: string }) {
	for (const end = Date.now() + REST_LIMIT; ; ) {
		const centre = await seekCentre(w, what);
		const since = (await w.callPage('sinceScroll', []).catch(() => null)) as number | null;
		if (since === null || since >= STILL_BEFORE || Date.now() >= end) return centre;
		await delay(STILL_BEFORE - since);
	}
}

/**
 * Presses the control at its centre, the page at rest. `beforeTap` runs once the control is sought and marked, just before the tap
 * (the press's count is armed there, so that it knows the control and the seek's own scroll is behind it); its
 * answer is given back.
 */
export async function press<T>(w: InputWindow, what: { css: string; text?: string }, beforeTap?: () => Promise<T>): Promise<T | undefined> {
	const { x, y } = await restingCentre(w, what);
	checkpoint();
	const before = beforeTap ? await beforeTap() : undefined;
	await tap(w, x, y);
	return before;
}

/** Keys pressed together, in order, released in reverse: a chord such as Shift+Tab. */
export async function chord(w: InputWindow, codes: string[]) {
	await w.snapshotWindows();
	const s = await w.on();
	await s.performActions([
		{
			type: 'key',
			id: 'keyboard',
			actions: [
				...codes.map((value) => ({ type: 'keyDown', value })),
				...[...codes].reverse().map((value) => ({ type: 'keyUp', value }))
			]
		}
	]);
	await s.releaseActions();
}

export async function keys(w: InputWindow, codes: string[]) {
	await w.snapshotWindows();
	const s = await w.on();
	await s.performActions([
		{
			type: 'key',
			id: 'keyboard',
			actions: codes.flatMap((value) => [
				{ type: 'keyDown', value },
				{ type: 'keyUp', value }
			])
		}
	]);
	await s.releaseActions();
}

export async function fill(w: InputWindow, what: { css: string }, text: string) {
	const { x, y } = await restingCentre(w, what);
	checkpoint();
	await tap(w, x, y);
	checkpoint();
	// SafariDriver drops keys sent as actions now and then: the field is given them itself, in
	// the frame that holds it when it is in one (a mirrored sign-in page).
	if (w.engine !== 'safari' || !(await typeIntoMarked(w, text))) await keys(w, [...text]);
}

/**
 * Types into the control `seek` marked with Element Send Keys, looking for it in the page and
 * then in its frames (same-origin ones, which a page can mark controls in), a few levels deep.
 * Returns whether it was found.
 */
export async function typeIntoMarked(w: InputWindow, text: string): Promise<boolean> {
	const s = await w.on();
	// WebDriver's Switch To Frame, which WebdriverIO keeps out of its types (its own switchFrame
	// wants its element objects): an element reference picks the frame, null the top document.
	const frames = s as unknown as { switchToFrame(id: object | null): Promise<void> };
	const search = async (depth: number): Promise<boolean> => {
		const [element] = await s.findElements('css selector', '[data-ci-target]');
		if (element) {
			await s.elementSendKeys(elementId(element), text);
			return true;
		}
		if (depth >= 3) return false;
		for (const frame of await s.findElements('css selector', 'iframe, frame')) {
			checkpoint();
			await frames.switchToFrame(frame);
			try {
				if (await search(depth + 1)) return true;
			} finally {
				await s.switchToParentFrame();
			}
		}
		return false;
	};
	try {
		return await search(0);
	} finally {
		await frames.switchToFrame(null);
	}
}

export async function swipe(w: InputWindow, from: Point, to: Point, ms: number) {
	// Headless, the still is the viewport. With a window, where the page starts in it is known exactly
	// only from a control found by its markers: the bars' formula takes a side panel (Opera's sidebar,
	// at the left only) for half at each side.
	const exact = placed.get(w);
	if (!w.headless && (!exact || exact.bars !== w.viewportOffset || exact.viewport !== w.viewport))
		throw Error(
			'A swipe in screen pixels needs to know where the page is on the screen, which only a control found by its markers tells exactly (locate) since the window was last sized: none was'
		);
	const offset = w.headless ? screenOffset(w) : exact!;
	const scale =
		offset.scale ||
		(w.viewport?.devicePixelRatio ?? w.settings.baseRatio) * (w.settings.current.zoom / 100);
	const css = (p: Point) => ({
		x: Math.round((p.x - offset.x) / scale),
		y: Math.round((p.y - offset.y) / scale)
	});
	const [a, b] = [css(from), css(to)];
	const s = await w.on();
	await s.performActions([
		{
			type: 'pointer',
			id: 'swipe',
			parameters: { pointerType: pointer(w) },
			actions: [
				{ type: 'pointerMove', duration: 0, origin: 'viewport', ...a },
				{ type: 'pointerDown', button: 0 },
				{ type: 'pointerMove', duration: ms, origin: 'viewport', ...b },
				{ type: 'pointerUp', button: 0 }
			]
		}
	]);
	await s.releaseActions();
}
