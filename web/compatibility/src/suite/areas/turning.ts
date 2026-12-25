// Turning the device: the dialog comes back exactly as it was after turning twice (its parts to the
// hundredth of a pixel, and the picture), a tablet turned on several pages keeps its layout, turning
// while typing keeps the field in sight, and swiping behind a dialog (bars folding or coming back)
// never takes its buttons away. Desktops turn by swapping the window's sides.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Device } from '../../devices/device.ts';
import { restored } from '../pixels.ts';
import { area, scenario, skip } from '../context.ts';
import { fits, PHONE, resize, type Box } from '../boxes.ts';
import { openPin, PIN } from '../layers.ts';
import { audit, inspect, settled, until, untilSaying, visit } from '../steps.ts';
import { messageOf } from '../../errors.ts';

/** Turns the device, or swaps a window's sides; returns how to turn it back. */
async function turn(d: Device, to: 'portrait' | 'landscape', phone: Box = PHONE) {
	if (d.orientation) await d.orientation.set(to);
	else {
		if (!d.window?.emulated || !fits(d, phone)) skip(`${d.info.browser} on ${d.info.system} can neither turn nor be as narrow as a phone`);
		await resize(d, to === 'portrait' ? phone : [phone[1], phone[0]]);
	}
	await settled(d);
}

/**
 * A still picture of the dialog: once its parts hold still, and once the picture is as wide as the part
 * of the page the screen shows, in the screen's pixels (a window or screen can lag behind what the page
 * already knows of a turn). That width is the visual viewport's, at its scale: `innerWidth` is rounded
 * to whole CSS pixels (392 for the 392.7 of a 1080-pixel screen at 2.75), and on a screen narrower than
 * 320 CSS pixels the app lays a 320-pixel page out at a smaller scale (app.html), so `innerWidth` times
 * the pixel ratio missed the picture by 2 to 4 pixels, or by the page's scale, on 35 phones of CI run
 * 51320866412.
 */
async function still(d: Device): Promise<[Buffer, string]> {
	let last: string | undefined;
	await until(
		async () => {
			const now = await d.call('dialogPlaces', []);
			const same = now === last;
			last = now;
			if (!same) await delay(300);
			return same;
		},
		(same) => same,
		'a still dialog',
		30_000
	);
	const { visual, devicePixelRatio } = await d.call('viewport', []);
	const wide = Math.round(visual.width * visual.scale * devicePixelRatio);
	const picture = await until(
		() => d.screenshot('viewport'),
		(png) => Math.abs(png.readUInt32BE(16) - wide) <= 1,
		`a picture as wide as the page (${wide} pixels)`,
		20_000,
		300
	);
	if ((await d.call('dialogPlaces', [])) !== last) return still(d);
	return [picture, last!];
}

/**
 * Puts the keyboard away once its field has lost the focus. It goes by itself then, a moment later: hidden
 * by hand while it was still going, Android's Back came after it had gone and closed the dialog (Firefox
 * 152 on an Android 16 tablet, CI run 51780356296). Only one that stays is put away.
 */
async function keyboardGone(d: Device) {
	if (!d.keyboard) return;
	for (const end = Date.now() + 5000; await d.keyboard.shown(); await delay(250))
		if (Date.now() > end) return d.keyboard.hide();
}

area(() => {
	scenario('dialog after turning twice', async (_t, c) => {
		const d = c.device;
		await turn(d, 'portrait');
		await openPin(d, c.site);
		await d.call('blur', []);
		await keyboardGone(d);
		await delay(500);
		const [before, placed] = await still(d);
		await turn(d, 'landscape');
		await inspect(d, PIN.submit);
		await turn(d, 'portrait');
		await delay(500);
		const [after, moved] = await still(d);
		if (moved !== placed) throw Error(`The dialog moved: ${placed} became ${moved}`);
		// pixelmatch (suite/pixels.ts) leaves anti-aliased pixels out (text is never drawn twice exactly
		// alike) and allows NOTICEABLE, 0.2% of the pixels: a caret or a loading bar, never a moved part
		// of the dialog, whose places are compared to the hundredth of a pixel above. iOS 15 draws the
		// edges of the dialog's parts again a pixel aside after a turn (CI run 51497325102: 0.48%, the
		// parts in place): there an edge counts only where neither picture has its colour within a pixel.
		const same = restored(before, after, { redrawn: c.target.kind === 'ios' && /^15\./.test(c.target.version) });
		if (!same.same) {
			await mkdir(join(c.results, 'turning'), { recursive: true });
			await writeFile(join(c.results, 'turning', 'before.png'), before);
			await writeFile(join(c.results, 'turning', 'after.png'), after);
			if (same.picture) await writeFile(join(c.results, 'turning', 'difference.png'), same.picture);
			throw Error(
				same.otherSize
					? 'The page came back at another size'
					: `The page did not return to its first appearance: ${(same.share * 100).toFixed(2)}% of it changed (turning/difference.png)`
			);
		}
	});

	scenario('turning a tablet on every page', async (_t, c) => {
		const d = c.device;
		const tablet = (c.target.kind === 'ios' || c.target.kind === 'android') && c.target.family !== 'phone';
		if (d.orientation && !tablet) skip('A phone: its pages are turned in its screen configurations');
		// Chrome 120 and 124 crashed on this jump: one resize crosses 1024 px and splits the page.
		const problems: string[] = [];
		for (const route of ['services', 'services/fees', 'settings/security', 'elearning', 'map']) {
			await turn(d, 'portrait', [800, 1120]);
			await visit(d, c.site, route);
			await turn(d, 'landscape', [640, 1210]);
			await audit(d, route).catch((e: unknown) => problems.push(messageOf(e)));
		}
		if (problems.length) throw Error(problems.join(' || '));
	});

	scenario('turning while typing', async (_t, c) => {
		const d = c.device;
		if (!d.orientation || !d.keyboard) skip('Only phones and tablets turn with an on-screen keyboard up');
		await d.orientation.set('portrait');
		await openPin(d, c.site);
		if (!(await d.keyboard.shown())) await d.press({ css: PIN.field });
		await untilSaying(d, () => d.keyboard!.shown(), (up) => up, 'the on-screen keyboard', 20_000);
		for (const to of ['landscape', 'portrait'] as const) {
			await d.orientation.set(to);
			await settled(d);
			if (!(await d.keyboard.shown())) continue;
			// What is typed must show; some keyboards leave hardly more than the field's own height.
			const { height } = await d.call('inspect', []);
			if (height >= 60) await inspect(d, PIN.field);
			else if (height >= 36 && !(await d.call('reachable', [PIN.field]))) throw Error(`The field is hidden in the ${height}px left`);
		}
		await d.keyboard.hide();
		await settled(d);
		await inspect(d, PIN.submit);
		await d.press({ css: PIN.cancel });
		await until(() => d.call('exists', [PIN.dialog], { again: true }), (e) => !e, 'Cancel to close the dialog');
	});

	scenario('swiping behind a dialog', async (_t, c) => {
		const d = c.device;
		if (!d.info.touch) skip('A mouse does not swipe the page behind a dialog');
		await openPin(d, c.site);
		if (d.keyboard && (await d.keyboard.shown())) await d.keyboard.hide();
		await settled(d);
		const png = await d.screenshot('screen');
		const width = png.readUInt32BE(16);
		const height = png.readUInt32BE(20);
		const x = Math.round(width / 2);
		for (const [from, to] of [
			[0.68, 0.3],
			[0.3, 0.68]
		]) {
			// Up, then down, through the middle of the screen as a thumb swipes: over the dialog
			// itself, which hands a drag it does not scroll to the page and the browser's bars behind it.
			await d.swipe({ x, y: Math.round(height * from) }, { x, y: Math.round(height * to) }, 380);
			await settled(d);
			// Browser bars that fold or return behind the dialog must not take its buttons away.
			await inspect(d, PIN.submit);
			await inspect(d, PIN.cancel);
		}
		await d.press({ css: PIN.cancel });
		await until(() => d.call('exists', [PIN.dialog], { again: true }), (e) => !e, 'Cancel to close the dialog');
	});

});
