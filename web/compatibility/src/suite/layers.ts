// The layers that open over a page (config/scenarios.ts' layers), and the PIN dialog most scenarios
// open: how a student opens, uses and closes them.
import { setTimeout as delay } from 'node:timers/promises';
import { madeUpCamera } from '../config/camera.ts';
import { DIALOG, layers } from '../config/scenarios.ts';
import type { Flow, Layer, Target } from '../config/schema.ts';
import type { Device, Point } from '../devices/device.ts';
import type { Site } from '../site/contract.ts';
import { DESKTOP, PHONE, sameBox, type Box } from './boxes.ts';
import { noteInReport, skip } from './context.ts';
import { closedByEscape, secondEscape } from './focusWalk.ts';
import { inTurn } from './inTurn.ts';
import { messageOf } from '../errors.ts';
import { videoVerdict } from './videoHere.ts';
import { audit, cannotPlay, fatal, firefoxPlays, inspect, keyboardUp, onceFree, runSteps, settled, until, untilSaying, visit } from './steps.ts';
import { messageShows, noMessage, turn } from './upright.ts';

export const PIN = {
	dialog: DIALOG,
	/** Its last footer button: what the width sweep checks stays inside the frame. */
	confirm: DIALOG + ' footer button:last-child',
	field: DIALOG + ' input[data-autofocus]',
	submit: DIALOG + ' footer button[type="submit"]',
	cancel: DIALOG + ' footer button:first-child',
	invalid: DIALOG + ' input[aria-invalid="true"]'
} as const;

export function layerNamed(name: string): Layer {
	const layer = layers.find((l) => l.name === name);
	if (!layer) throw Error(`No layer is named ${name}`);
	return layer;
}

/** Opens the PIN dialog of the security settings, as a student does, and waits until it is in place. */
export async function openPin(d: Device, site: Site) {
	await visit(d, site, 'settings/security');
	await runSteps(d, layerNamed('pin-create').open);
	await until(() => d.call('exists', [PIN.field], { again: true }), (e) => e, 'the PIN dialog');
	await settled(d);
}

/** How far a panel may stand from its anchor and still be beside it: its margin and a little. */
const BESIDE_GAP = 24;

/**
 * Where the layer shows a panel beside what opened it (Layer.beside), that the whole panel is in the
 * window and next to its anchor, on one side and overlapping it on the other axis: open is not
 * enough (Firefox 162 opened an event's details with 22 of their 380 pixels in the window).
 * Nothing to check where the panel is not shown as such (a phone's sheet).
 */
export async function besideItsAnchor(d: Device, layer: Layer): Promise<string | undefined> {
	if (!layer.beside) return undefined;
	const panel = await d.call('inspect', [layer.beside.panel], { again: true });
	const anchor = await d.call('inspect', [layer.beside.anchor], { again: true });
	if (!panel.rect || !anchor.rect) return undefined;
	const [pl, pt, pr, pb] = panel.rect;
	if (pr - pl < 1 || pb - pt < 1) return undefined;
	const [al, at, ar, ab] = anchor.rect;
	const where = `the panel at ${[pl, pt, pr, pb].map(Math.round).join(',')}, its anchor at ${[al, at, ar, ab].map(Math.round).join(',')}, the window ${Math.round(panel.width)}×${Math.round(panel.height)}`;
	if (pl < panel.left - 1 || pt < panel.top - 1 || pr > panel.left + panel.width + 1 || pb > panel.top + panel.height + 1)
		return `${layer.beside.panel} is not whole in the window (${where})`;
	const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0) > 0;
	const near = (gap: number) => gap >= -BESIDE_GAP && gap <= BESIDE_GAP;
	const sideways = overlap(pt, pb, at, ab) && (near(pl - ar) || near(al - pr));
	const stacked = overlap(pl, pr, al, ar) && (near(pt - ab) || near(at - pb));
	if (!sideways && !stacked) return `${layer.beside.panel} is not beside its anchor (${where})`;
	return undefined;
}

/**
 * Where a step on a lesson failed: if the player has given up, whether the device can play the lessons at all
 * (suite/videoHere.ts). The bare clip is played beside the player, then, once the page as it stands (its
 * controls, its layout) has passed its audit, on a page without a player opened afresh: a player the app keeps
 * could hold the few decoders a phone has, and make the clip fail beside it. Skips only where the clip fails to
 * decode there too, and never a desktop Firefox (steps.ts `firefoxPlays`); otherwise throws, the step's failure
 * with the player's.
 */
export async function videoHere(d: Device, site: Site, route: string, error: unknown): Promise<never> {
	const failed = await d.call('playerFailed', [], { again: true }).catch(() => null);
	if (!failed) throw error;
	// No clip where the player's own error names the network or the source (videoVerdict).
	const tried = failed.code === null || failed.code === 3;
	const beside = tried ? await d.call('decodesClip', [], { again: true, timeout: 20_000 }) : undefined;
	let away: Awaited<ReturnType<typeof decodesClipAway>> | undefined;
	if (tried)
		try {
			await audit(d, route);
			away = await decodesClipAway(d, site);
		} catch (also) {
			if (fatal(also)) throw also;
			// Said together: why the lesson failed, and what the check after it found.
			throw Error(`${messageOf(error)}; the player gave up ("${failed.text}"); then: ${messageOf(also)}`, { cause: error });
		}
	const verdict = videoVerdict(failed, beside, away);
	if (!verdict) throw error;
	if ('ours' in verdict) throw Error(`${messageOf(error)}; ${verdict.ours}`, { cause: error });
	firefoxPlays(d, `${messageOf(error)}; ${verdict.skip}`);
	skip(`${verdict.skip} (${d.info.browser} ${d.info.browserVersion} on ${d.info.system}, ${d.info.device})`);
}

/** How long the player may take to say that it gives up: it starts a stream that breaks off again after 0, 1 and 3 s first. */
const GIVES_UP = 15_000;

/**
 * Steps that need a lesson playing. Where they fail, the player is given the time to say that it gives up, for its
 * controls come and go while it starts the stream again; then `videoHere` tells whether the device or the app is the cause.
 */
export async function onLesson(d: Device, site: Site, route: string, steps: () => Promise<void>, wait = GIVES_UP): Promise<void> {
	try {
		await steps();
	} catch (error) {
		if (fatal(error)) throw error;
		await until(() => d.call('playerFailed', [], { again: true }), (failed) => failed !== null, 'the player to give up', wait).catch((also: unknown) => {
			if (fatal(also)) throw also;
		});
		await videoHere(d, site, route, error);
	}
}

/** The bare clip on a page without a player, loaded afresh. */
async function decodesClipAway(d: Device, site: Site) {
	await d.open(site.url('demo', 'services'));
	await until(() => d.call('exists', ['main'], { again: true }), (e) => e, 'a page without a player', 30_000);
	return d.call('decodesClip', [], { again: true, timeout: 20_000 });
}

/** Opens a layer as `layers` describes it, filled in if it says so; the keyboard put away after. */
export async function openLayer(d: Device, site: Site, layer: Layer) {
	await visit(d, site, layer.route, layer.needs === 'video' ? { player: false } : {});
	if (layer.needs === 'video') await runSteps(d, layer.open).catch((error: unknown) => videoHere(d, site, layer.route, error));
	else await runSteps(d, layer.open);
	await untilSaying(d, () => d.call('layer', [], { again: true }), (kind) => kind !== null, `the layer ${layer.name} to open`);
	if (layer.shows) await runSteps(d, [layer.shows]);
	if (layer.fill) await runSteps(d, [layer.fill]);
	if (d.keyboard && (await d.keyboard.shown())) await d.keyboard.hide();
	await settled(d);
}

/** Whether a layer opens on the scanner where there is a camera: the page then asks for it at once. */
export const opensScanner = (layer: Pick<Layer, 'needs' | 'scans'>) => layer.needs === 'camera' || !!layer.scans;

/** How long the browser's camera question may take to stand over the scanner: under 5 s on iOS 27.2 (run 52089260966). */
const CAMERA_ASKED = 8000;

/**
 * Declines the camera question the scanner just opened brings up, as `popups.refuseCamera` does; whether it did.
 * For a scenario that only looks at the layer (axe): it ended with the question over the page. One that presses on
 * meets it by itself. Both are said in the report, the question declined and none in the time: one that comes later
 * still fails the scenario at its end.
 */
export async function cameraRefused(d: Device, say: (line: string) => void, wait = CAMERA_ASKED): Promise<boolean> {
	const popups = d.popups;
	if (!popups?.refuseCamera || !(await d.call('hasCamera', [], { again: true }))) return false;
	const end = Date.now() + wait;
	for (;;) {
		if (await popups.refuseCamera()) {
			say("The browser's camera question came over the scanner: declined");
			return true;
		}
		if (Date.now() > end) {
			say(`The browser did not ask for the camera in ${wait / 1000} s`);
			return false;
		}
		await delay(300);
	}
}

/**
 * Why the browser cannot open a layer at all, or carry out a flow's steps as they are written (a flow
 * for the page with no camera where it has one, its twin for the camera elsewhere), or nothing.
 */
export async function cannotOpen(d: Device, layer: { needs?: Layer['needs'] | Flow['needs'] }): Promise<string | undefined> {
	if (layer.needs === 'video') {
		const why = await cannotPlay(d);
		if (why) return why;
	}
	if (layer.needs === 'camera' && !(await d.call('hasCamera', [], { again: true })))
		return 'There is no camera here: the page offers no scanner';
	if (layer.needs === 'no-camera' && (await d.call('hasCamera', [], { again: true })))
		return 'There is a camera here: the page opens its scanner first, which the flow for the camera takes';
	return undefined;
}

/**
 * Why a layer or a flow is not for this device and window, or nothing where it is: of the other layout
 * for this target and size (`layerFits`), one the browser cannot open (`cannotOpen`), or, for a flow
 * (`flow`), of the phone layout where the page is laid out at 600 px or more (a phone on its side: the
 * app shows its wide layout there). One answer for a scenario of its own and for the scenarios that
 * run every layer or flow in one session, so that they cannot drift apart (the turned iPhone 15.5 ran
 * library-phone-list in "reduced motion: flows" while "flow library-phone-list" skipped itself, 25 Dec
 * 2026). The width is the page's where the flow starts. Not for layers: a phone layer has a limit of
 * its own (the canteen's dish opens as a dialog while its page is under 740 px, in windows up to about
 * 867 px), so 600 would leave it out of turned phones where it opens.
 */
export async function leftOut(
	d: Device,
	target: Target,
	item: Pick<Layer, 'wide' | 'phone' | 'scans'> & { needs?: Layer['needs'] | Flow['needs'] },
	box: Box | undefined,
	flow = false
): Promise<string | undefined> {
	if (!layerFits(item, target, box)) return `It is for the ${item.wide ? 'wide' : 'phone'} layout, which this ${box ? 'window' : 'screen'} does not show`;
	if (item.scans || item.needs === 'camera' || item.needs === 'no-camera') await cameraAsRuled(d, target);
	const why = await cannotOpen(d, item);
	if (why) return why;
	if (flow && item.phone && (await d.call('inspect', [], { again: true })).layoutWidth >= 600) return 'This screen is too wide for the phone layout';
	return undefined;
}

/**
 * Opens each layer, audits its page and closes it, whatever the others gave; what failed, each named. One not for
 * this device or window is said (`leftOut`); where even that fails, it is the one layer's problem.
 */
export function layersInTurn(t: Parameters<typeof inTurn>[0], d: Device, target: Target, site: Site, all: readonly Layer[], box: Box | undefined): Promise<string[]> {
	return inTurn(t, all, async (layer) => {
		const why = await leftOut(d, target, layer, box);
		if (why) skip(why);
		await openLayer(d, site, layer);
		await audit(d, `${layer.name} open`);
		await closeLayer(d, layer);
	});
}

/**
 * Throws where the page's camera is not what config/camera.ts gives the target: a made-up camera that
 * did not come up would leave the scanner's flow out with a green run, and a camera where none was made
 * up is a real one. Not on iOS, whose simulator decides for itself.
 */
export async function cameraAsRuled(d: Device, target: Target): Promise<void> {
	if (target.kind === 'ios') return;
	const has = await d.call('hasCamera', [], { again: true });
	if (madeUpCamera(target) && !has)
		throw Error(`The made-up camera is not there: ${d.info.browser} lists no camera, though config/camera.ts gives this target one`);
	if (!madeUpCamera(target) && has)
		throw Error(`${d.info.browser} lists a camera, though config/camera.ts gives this target none: it would be a real one`);
}

/**
 * Whether a layer is for a configuration's layout: `wide` only where the app shows its desktop layout
 * (a desktop window), `phone` only on the phone layout (a phone, or a desktop at a phone's size). With
 * no box the page is at the device's own size, known only for phones and tablets: a desktop window
 * left as it is shows neither layout for sure, so neither kind of layer runs there.
 */
export function layerFits(layer: Pick<Layer, 'wide' | 'phone'>, target: Target, box: Box | undefined): boolean {
	if (box) return !((layer.wide && !sameBox(box, DESKTOP)) || (layer.phone && !sameBox(box, PHONE)));
	if (layer.wide) return false;
	return !layer.phone || ((target.kind === 'ios' || target.kind === 'android') && target.family === 'phone');
}

/** Closes the top layer as the device's user would: Escape on a keyboard, its close button by touch. */
export async function closeLayer(d: Device, layer: Layer) {
	const open = await d.call('depth', [], { again: true });
	const closed = (what: string, ms: number) => until(() => d.call('depth', [], { again: true }), (depth) => depth < open, what, ms);
	if (d.key && !d.info.touch) {
		const key = d.key.bind(d);
		// Safari on a Mac may take the first for its offer of a saved password (focusWalk.ts).
		const why = d.info.browser === 'safari' ? secondEscape(true, await d.call('focusState', [], { again: true })) : null;
		// The first one empties a search box.
		if (layer.fill) await key('Escape');
		const said = await closedByEscape(
			{ press: () => key('Escape'), closed: (what, ms) => closed(`${layer.name} to close (${what})`, ms), wait: (ms) => delay(ms) },
			why
		);
		if (said) noteInReport(`${layer.name}: ${said}`);
		return undefined;
	}
	const closer = await d.call('closer', []);
	if (!closer) return 'it has no close button to press';
	await onceFree(() => d.press({ css: closer }));
	await closed(`${layer.name} to close`, 8000);
	return undefined;
}



/**
 * The PIN dialog as a student uses it on a phone: its buttons clear of the browser's bars (and, with
 * `keyboard`, of the on-screen keyboard over the field), the empty PIN refused, the page back to its
 * height once the keyboard goes, and Cancel closing it. With `keyboard` the phone is turned while the
 * dialog is open, before Cancel; one that stays `upright` (suite/upright.ts) shows the message to turn it
 * back, and turned back the dialog is still open.
 */
/**
 * Under 140 px of visible height the dialog scrolls as a whole, by design (the app's Dialog.svelte,
 * `data-tiny`: actions held in place would fill what little the keys leave and hide what is typed).
 * Its actions are then a scroll away, and a person scrolls the dialog to them with the keys still up:
 * so does this, by slow drags up from where the field showed, each half of what shows, until `action` shows or the
 * dialog moves no more (four at most). Then it must be in view whole and pressable (`useTheDialog`): that
 * check is made once, after. Anywhere else the dialog is not touched: its footer must be in view without
 * scrolling. Whether it shows is asked of `inspect`, which on iOS 15 looks at the screen, the page's own
 * offset being wrong there while the keys are up.
 */
async function toTinyAction(d: Device, action: string, at: Point) {
	const { devicePixelRatio } = await d.call('viewport', []);
	let last = '';
	for (let drag = 0; drag < 4; drag++) {
		const found = await d.call('inspect', [action]);
		const place = JSON.stringify(found.rect);
		if (!found.violation || place === last) break;
		last = place;
		// Slow, so that no fling carries the dialog on after the finger stops.
		await d.swipe(at, { x: at.x, y: Math.round(at.y - (found.height / 2) * devicePixelRatio) }, 1200);
		await settled(d);
	}
	if (!(await d.keyboard!.shown())) throw Error('The keyboard went away while the dialog was scrolled to its actions');
}

export async function useTheDialog(d: Device, site: Site, options: { keyboard?: boolean; upright?: boolean } = {}) {
	await openPin(d, site);
	await inspect(d);
	if (options.keyboard) {
		if (!d.keyboard) skip(`${d.info.browser} on ${d.info.system} has no on-screen keyboard`);
		await keyboardUp(d, PIN.field);
		await settled(d);
		await inspect(d, PIN.field);
	} else if (d.keyboard && (await d.keyboard.shown())) {
		await d.keyboard.hide();
		await settled(d);
	}
	// Where the field shows: the drags start there, inside the dialog, which takes all that shows. Asked
	// once, since it brings the field back into view.
	const tiny = options.keyboard && (await d.call('exists', [PIN.dialog + '[data-tiny]']));
	const from = tiny ? await onceFree(() => d.locate({ css: PIN.field })) : undefined;
	// From the top down: one above the other, in large text, Cancel is the lower one, and in a tiny dialog
	// under the edge still once the other shows (Firefox on a small phone, text at 200 %).
	for (const action of [PIN.submit, PIN.cancel]) {
		if (from) await toTinyAction(d, action, from);
		await inspect(d, action);
	}
	if (await d.call('exists', [PIN.invalid])) throw Error('The empty PIN is refused before it is sent');
	await onceFree(() => d.press({ css: PIN.submit }));
	await until(() => d.call('exists', [PIN.invalid], { again: true }), (e) => e, 'the empty PIN to be refused');
	if (d.keyboard && (await d.keyboard.shown())) await d.keyboard.hide();
	await settled(d);
	const after = await inspect(d);
	// A keyboard that left its gap behind shows as a page shorter than before it opened. Firefox enlarges
	// a small field and leaves the page so: compare at the zoom the page is at.
	const whole = after.layoutHeight * Math.min(1, after.width / after.layoutWidth);
	if (options.keyboard && after.height < whole - 60) throw Error(`The page stayed ${after.height}px high after the keyboard closed`);
	if (options.keyboard && d.orientation && options.upright) {
		await turn(d, 'landscape');
		await messageShows(d, 'turned with the PIN dialog open');
		await turn(d, 'portrait');
		await noMessage(d, 'turned back with the PIN dialog open');
		if (!(await d.call('exists', [PIN.dialog], { again: true }))) throw Error('Turned back, the PIN dialog is gone');
	} else if (options.keyboard && d.orientation) {
		await d.orientation.set((await d.orientation.get()) === 'portrait' ? 'landscape' : 'portrait');
		await settled(d);
	}
	await onceFree(() => d.press({ css: PIN.cancel }));
	await until(() => d.call('exists', [PIN.dialog], { again: true }), (e) => !e, 'Cancel to close the dialog');
	await inspect(d);
}
