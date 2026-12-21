// The layers that open over a page (config/scenarios.ts' layers), and the PIN dialog most scenarios
// open: how a student opens, uses and closes them.
import { DIALOG, layers } from '../config/scenarios.ts';
import type { Flow, Layer, Target } from '../config/schema.ts';
import type { Device } from '../devices/device.ts';
import type { Site } from '../site/contract.ts';
import { DESKTOP, PHONE, sameBox, type Box } from './boxes.ts';
import { skip } from './context.ts';
import { inspect, runSteps, settled, until, visit } from './steps.ts';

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

/** Opens a layer as `layers` describes it, filled in if it says so; the keyboard put away after. */
export async function openLayer(d: Device, site: Site, layer: Layer) {
	await visit(d, site, layer.route);
	await runSteps(d, layer.open);
	await until(() => d.call('layer', [], { again: true }), (kind) => kind !== null, `the layer ${layer.name} to open`);
	if (layer.fill) await runSteps(d, [layer.fill]);
	if (d.keyboard && (await d.keyboard.shown())) await d.keyboard.hide();
	await settled(d);
}

/**
 * Why the browser cannot open a layer at all, or carry out a flow's steps as they are written (a flow
 * for the page with no camera where it has one, its twin for the camera elsewhere), or nothing.
 */
export async function cannotOpen(d: Device, layer: { needs?: Layer['needs'] | Flow['needs'] }): Promise<string | undefined> {
	if (layer.needs === 'video') {
		// Opera for Linux ships without an H.264 decoder and says it plays it all the same.
		if (d.info.browser === 'opera' && d.info.platform === 'desktop') return 'Opera for Linux has no H.264 decoder (declared out of scope)';
		if (!(await d.call('playsVideo', [], { again: true }))) return 'This browser cannot play the lessons';
	}
	if (layer.needs === 'camera' && !(await d.call('hasCamera', [], { again: true })))
		return 'There is no camera here: the page offers no scanner';
	if (layer.needs === 'no-camera' && (await d.call('hasCamera', [], { again: true })))
		return 'There is a camera here: the page opens its scanner first, which the flow for the camera takes';
	return undefined;
}

/**
 * Whether a layer is for a configuration's layout: `wide` only where the app shows its desktop layout
 * (a desktop window), `phone` only on the phone layout (a phone, or a desktop at a phone's size). With
 * no box the page is at the device's own size, known only for phones and tablets: a desktop window
 * left as it is shows neither layout for sure, so neither kind of layer runs there.
 */
export function layerFits(layer: Layer, target: Target, box: Box | undefined): boolean {
	if (box) return !((layer.wide && !sameBox(box, DESKTOP)) || (layer.phone && !sameBox(box, PHONE)));
	if (layer.wide) return false;
	return !layer.phone || ((target.kind === 'ios' || target.kind === 'android') && target.family === 'phone');
}

/** Closes the top layer as the device's user would: Escape on a keyboard, its close button by touch. */
export async function closeLayer(d: Device, layer: Layer) {
	const open = await d.call('depth', [], { again: true });
	if (d.key && !d.info.touch) {
		await d.key('Escape');
		// The first one empties a search box.
		if (layer.fill) await d.key('Escape');
	} else {
		const closer = await d.call('closer', []);
		if (!closer) return 'it has no close button to press';
		await d.press({ css: closer });
	}
	await until(() => d.call('depth', [], { again: true }), (depth) => depth < open, `${layer.name} to close`, 8000);
	return undefined;
}



/**
 * The PIN dialog as a student uses it on a phone: its buttons clear of the browser's bars (and, with
 * `keyboard`, of the on-screen keyboard over the field), the empty PIN refused, the page back to its
 * height once the keyboard goes, and Cancel closing it. With `keyboard` the phone is turned while the
 * dialog is open, before Cancel.
 */
export async function useTheDialog(d: Device, site: Site, options: { keyboard?: boolean } = {}) {
	await openPin(d, site);
	await inspect(d);
	if (options.keyboard) {
		if (!d.keyboard) skip(`${d.info.browser} on ${d.info.system} has no on-screen keyboard`);
		if (!(await d.keyboard.shown())) await d.press({ css: PIN.field });
		await until(() => d.keyboard!.shown(), (up) => up, 'the on-screen keyboard', 20_000);
		await settled(d);
		await inspect(d, PIN.field);
	} else if (d.keyboard && (await d.keyboard.shown())) {
		await d.keyboard.hide();
		await settled(d);
	}
	await inspect(d, PIN.cancel);
	await inspect(d, PIN.submit);
	if (await d.call('exists', [PIN.invalid])) throw Error('The empty PIN is refused before it is sent');
	await d.press({ css: PIN.submit });
	await until(() => d.call('exists', [PIN.invalid], { again: true }), (e) => e, 'the empty PIN to be refused');
	if (d.keyboard && (await d.keyboard.shown())) await d.keyboard.hide();
	await settled(d);
	const after = await inspect(d);
	// A keyboard that left its gap behind shows as a page shorter than before it opened. Firefox enlarges
	// a small field and leaves the page so: compare at the zoom the page is at.
	const whole = after.layoutHeight * Math.min(1, after.width / after.layoutWidth);
	if (options.keyboard && after.height < whole - 60) throw Error(`The page stayed ${after.height}px high after the keyboard closed`);
	if (options.keyboard && d.orientation) {
		await d.orientation.set((await d.orientation.get()) === 'portrait' ? 'landscape' : 'portrait');
		await settled(d);
	}
	await d.press({ css: PIN.cancel });
	await until(() => d.call('exists', [PIN.dialog], { again: true }), (e) => !e, 'Cancel to close the dialog');
	await inspect(d);
}
