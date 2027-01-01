// Where a control stands on the screen: the page marks it, a picture of the simulator shows the marks, and only what they
// show is pressed.
import { timed, wait as delay } from './timing.ts';
import { leaseSignal } from '../../core/lease.ts';
import { messageOf } from '../../errors.ts';
import type { Band, Rect, Viewport } from '../../page/contract.ts';
import { describeControl, NotPressable, PressCovered, type Point } from '../device.ts';
import { holdsStill, LIFT_EDGE, standing, viewText } from '../native.ts';
import { explainMarkers, findMarkers, markerBlobs, type Markers } from '../picture/markers.ts';
import { aboveFormBar, formBar, learn, nativeElements, predict, same, screenBand, type Mapping } from './geometry.ts';
import * as ui from './ui.ts';
import { isTablet, parseVersion } from './versions.ts';
import type { View } from './view.ts';

/** The least of a control that must show above Safari's form bar to be pressed there (px): WCAG 2.2's target size. */
const PRESSABLE = 24;
/** Finds the control, paints its markers and finds them on the screen. The markers decide. */
export async function mark(d: View, what: { css: string; text?: string }): Promise<{ at: Point; scale: number; reach: number }> {
	const name = describeControl(what);
	let again = false,
		lifted = false;
	for (let attempt = 1; attempt <= 3; attempt++) {
		const sought = await d.call('seek', [what]);
		if (sought !== 'found') {
			// Which of several, and what keeps each from a press: a menu open but invisible, one covered.
			const why = sought === 'missing' ? await d.call('unseen', [what]).catch(() => '') : '';
			throw new NotPressable(`${name}: ${why ? `not pressable: ${why}` : sought === 'missing' ? 'not found' : sought}`, sought, why);
		}
		const before = await d.call('target', []);
		if (!before) throw Error(`${name}: nothing marked`);
		// A field under the on-screen keyboard can neither be seen nor scrolled to while the keys take the
		// rest of the window (a phone turned): a person puts the keyboard away first, then presses it.
		// Not on iOS 15, whose page places its visible part wrong while the keys are up: there the
		// screen says (no mark shows, below), else a field in sight lost its keys (CI run 51497325102,
		// iOS 15.5: the PIN dialog's keyboard put away by the press meant to scroll the dialog).
		if (attempt < 3 && parseVersion(d.core.sim.version).major > 15 && underKeyboard(before) && (await d.keyboardShown())) {
			await d.hideKeyboard();
			continue;
		}
		const map = await d.mapping(before.viewport);
		const looked = await d.look(before, map).catch(async (error: unknown) => {
			// The page drew the control anew after it was marked, before the marks were painted: sought
			// afresh, as where its place changed (the installed app just opened, rented Mac, iPadOS 26.5,
			// 26 Dec 2026). With the control still marked it is the error it was.
			if (await d.call('target', [])) throw error;
			console.log(`${name}: gone from the page once it was marked (${messageOf(error)}); sought afresh`);
			return undefined;
		});
		if (!looked) continue;
		let { result, scale } = looked;
		// Half the control's height on the screen: its marks lie no farther from the middle.
		const reach = (before.rect.height / 2) * (looked.across / before.viewport.visual.width);
		// iOS 15 cuts the marks to a part of the window its page places wrong while the keys are up:
		// the screen says which part shows, and the control is marked in that part (a search result
		// half under the keys, CI run 51320866412, iOS 15.5). Covered there, it is still covered.
		if ((result.kind === 'missing' || result.kind === 'covered') && parseVersion(d.core.sim.version).major === 15 && (await d.keyboardShown())) {
			const band = await d.bandOnScreen();
			if (band) {
				console.log(`${name}: the screen shows the page from ${band[0].toFixed(1)} to ${band[1].toFixed(1)} px down, not where Safari 15 says: marked there`);
				({ result, scale } = await d.look(before, map, band));
			} else console.log(`${name}: no mark of it showed with the keys up: the part of the window that shows is not known`);
		}
		// Safari 27 now and then leaves its form bar in the part of the page it says is visible, and the bar
		// lies over the foot of a control: a person presses what shows above it. Marked there, all three
		// marks must still show on the screen: under anything else, or with less of it free than a target must
		// have (WCAG 2.2, 24 px), it is covered as before.
		let barOver = false;
		if (result.kind === 'covered') {
			const band = await d.bandAboveFormBar();
			const free = band ? Math.min(band[1], before.rect.y + before.rect.height) - Math.max(band[0], before.rect.y) : 0;
			if (band && free >= PRESSABLE) {
				const above = await d.look(before, map, band);
				if (above.result.kind === 'found') {
					({ result, scale } = above);
					barOver = true;
					const { rect } = before;
					const line = `form bar over the page: Safari on ${d.info.system} left its bar over the keys in the page's visible part (window ${viewText(before.viewport)}), and it lies over the control from ${Math.round(band[1] - rect.y)} of its ${Math.round(rect.height)} px down: ${name} pressed above it`;
					console.log(line);
					d.acted.push(line);
				}
			}
		}
		const after = await d.call('target', []);
		if (!after || !same(before.rect, after.rect)) continue;
		if (result.kind === 'found') {
			// Marked above the bar, the middle mark is not the control's middle, which `learn` takes it for.
			if (map && !barOver) d.core.mappings.set(d.mappingKey(before.viewport), learn(result.at, before.rect, before.viewport, map, scale));
			// The marks prove what is drawn, not who takes the tap: the page's own word on the point to
			// be pressed, next to them (page `aimed`, as on Android).
			const elsewhere = await d.call('aimed', []);
			if (elsewhere) throw new PressCovered(`${name}: the page says a press where it is marked meets ${elsewhere}, not the control`, elsewhere);
			return { at: result.at, scale, reach };
		}
		// No mark shows while the keys are up: they cover it, whatever the page says it shows (iOS
		// 17.5 turned, the page's visible part not shrunk by them: 14 fields in CI run 51154186076).
		// A person puts the keyboard away, then looks again.
		if (attempt < 3 && result.kind === 'missing' && (await d.keyboardShown())) {
			await d.hideKeyboard();
			continue;
		}
		// At the foot of the screen, under an iPad's home indicator, which no page knows of: a person
		// scrolls it up where the page or a box around it has room, and looks again, as on Android under
		// the gesture handle. Where nothing can scroll it still fails.
		if (attempt < 3 && !lifted && result.kind === 'covered') {
			const by = await d.call('liftFromBottom', [LIFT_EDGE]).catch(() => 0);
			if (by > 0) {
				lifted = true;
				console.log(`${name}: partly covered at the screen's foot; lifted ${Math.round(by)} px and looked at again`);
				await delay(400);
				continue;
			}
		}
		// One of the browser's own sheets came over the page during the scenario: Safari asks to save
		// the password after a sign-in on iOS 18.6 and 26.0 whatever provisioning set (the AutoFill
		// switch off as well: rented Mac, 24 Dec 2026), and it hid every control after it. Declined as
		// a person would, named in the log, and looked again; one that is not known still fails here.
		if (attempt < 3 && (result.kind === 'missing' || result.kind === 'covered')) {
			const answered = await d.answer();
			if (answered.length) {
				console.log(`${name}: ${answered.join(', ')} came over the page; declined, and looked again`);
				continue;
			}
		}
		// Covered in a page that was still changing: sought once more, once it and the window hold still,
		// as Android does for a covered one. The coffee page took the place of its sign-in form with the keyboard still
		// leaving: "50 €" was marked before the app's tab bar was back, and stood half under it from then
		// on (rented Mac, iOS 15.5, 25 Dec 2026). `seek` scrolls it clear, as a person would; one that is
		// covered there too fails.
		if (attempt < 3 && !again && result.kind === 'covered' && (await holdsStill(() => d.call('target', []), delay))) {
			again = true;
			console.log(`${name}: ${explainMarkers(result)} (${standing(before)}, window ${viewText(before.viewport)}); it holds still now, and is sought afresh`);
			continue;
		}
		throw Error(`${name}: ${explainMarkers(result)} (${standing(before)}, window ${viewText(before.viewport)}; then ${standing(after)}, window ${viewText(after.viewport)})`);
	}
	throw Error(`${name} kept moving while it was looked for`);
}

/** Paints the marked control's marks (in `band`, where given) and looks for them on the screen. */
export async function look(d: View, before: { rect: Rect; viewport: Viewport }, map: Mapping | undefined, band?: Band): Promise<{ result: Markers; scale: number; across: number }> {
	await d.call('paint', band ? [band] : []);
	let result: Markers = { kind: 'missing', screen: { width: 0, height: 0 } };
	let scale = 1;
	let across = 0;
	try {
		// Screenshots can lag the renderer by a few frames, after a turn above all.
		for (let look = 0; look < 5 && result.kind === 'missing'; look++) {
			if (look) await delay(300);
			const frame = await d.frame();
			scale = frame.scale;
			across = frame.size.width;
			const picture = await frame.picture();
			result = await timed('markers', () => findMarkers(picture, map && predict(before.rect, before.viewport, map, scale)));
		}
	} finally {
		if (!leaseSignal()?.aborted) await d.call('erase', []);
	}
	return { result, scale, across };
}

/**
 * The part of the window the screen shows, in the page's CSS pixels (geometry `screenBand`): the
 * marked control's marks drawn over all of it tie the page to the screen; the browser's top bars and
 * the keys (and the page's own height, right on iOS 15) bound it. Undefined when no mark showed.
 */
export async function bandOnScreen(d: View): Promise<Band | undefined> {
	const downs = await d.call('paint', [true]);
	let marks: ReturnType<typeof markerBlobs>;
	try {
		const picture = await (await d.frame()).picture();
		marks = await timed('markers', () => markerBlobs(picture));
	} finally {
		if (!leaseSignal()?.aborted) await d.call('erase', []);
	}
	const viewport = await d.viewport();
	const { frame, screen, bars, webView } = await d.screenPoints();
	const keys = (await ui.keysTop(d.native)) ?? screen.height;
	// With the keys up iOS 15 lists no web view (CI run 51497325102, iOS 15.5): Safari's page then
	// spans the screen's width below its top bars, as `estimate` takes it.
	const pixelsPerCss = ((webView?.width ?? screen.width) * frame.scale) / viewport.visual.width;
	const top = Math.max(bars.top, webView?.y ?? 0) * frame.scale;
	const bottom = Math.min(top + viewport.visual.height * pixelsPerCss, keys * frame.scale, (screen.height - bars.bottom) * frame.scale);
	return screenBand(marks, downs, { top, bottom }, pixelsPerCss);
}

/**
 * The part of the page above Safari's form bar, where Safari 27 on an iPhone left that bar in the part it says
 * is visible (geometry `aboveFormBar`): only that state, told by the browser's own tree and the marks on the
 * screen; undefined in any other, and where no keys or no such bar show.
 */
export async function bandAboveFormBar(d: View): Promise<Band | undefined> {
	const { target, sim } = d.core;
	if (target.browser !== 'safari' || isTablet(target) || parseVersion(sim.version).major < 27) return undefined;
	const keys = await ui.keysTop(d.native);
	if (keys === undefined) return undefined;
	const tree = nativeElements(await d.driver.getPageSource());
	const bar = formBar(tree);
	if (!bar) return undefined;
	const downs = await d.call('paint', [true]);
	let frame: Awaited<ReturnType<typeof d.frame>>;
	try {
		frame = await d.frame();
	} finally {
		if (!leaseSignal()?.aborted) await d.call('erase', []);
	}
	const picture = await frame.picture();
	const marks = await timed('markers', () => markerBlobs(picture));
	const { visual } = await d.viewport();
	// Upright or turned, Safari's page on an iPhone is as wide as its web view, the largest one listed.
	const wide = Math.max(0, ...tree.webViews.map((view) => view.width)) || frame.size.width / frame.scale;
	return aboveFormBar(marks, downs, { bar, keys }, visual, frame.scale, (wide * frame.scale) / visual.width);
}

/**
 * Whether a control's middle is outside the part of the window that shows, which the on-screen
 * keyboard shrinks (the visual viewport): above it or below it.
 */
export function underKeyboard(target: { rect: { y: number; height: number }; viewport: Viewport }) {
	const middle = target.rect.y + target.rect.height / 2;
	const { offsetTop, height } = target.viewport.visual;
	return middle < offsetTop || middle > offsetTop + height;
}
