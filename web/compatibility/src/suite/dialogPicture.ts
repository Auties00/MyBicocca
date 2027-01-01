// A still picture of the open dialog, and where the dialog is in it (areas/turning.ts).
import { setTimeout as delay } from 'node:timers/promises';
import type { Device } from '../devices/device.ts';
import type { Viewport } from '../page/contract.ts';
import type { DialogPlaces } from '../page/layers.ts';
import { asWide, type Part, pictured, restored } from './pixels.ts';
import { placesTold } from './otherBar.ts';
import { PIN } from './layers.ts';
import { until } from './wait.ts';

/**
 * A still picture of the dialog: once its parts hold still, and once the picture is as wide as the part
 * of the page the screen shows, in the screen's pixels (a window or screen can lag behind what the page
 * already knows of a turn). That width is the visual viewport's, at its scale: `innerWidth` is rounded
 * to whole CSS pixels (392 for the 392.7 of a 1080-pixel screen at 2.75), and on a screen narrower than
 * 320 CSS pixels the app lays a 320-pixel page out at a smaller scale (app.html), so `innerWidth` times
 * the pixel ratio missed the picture by 2 to 4 pixels, or by the page's scale, on 35 phones of CI run
 * 51320866412. A desktop's scroll bar beside the page is in the picture too (`pictured`).
 *
 * Two pictures in a row must be alike: Firefox on Android 10 had drawn only the upper left of the screen
 * after its zoom on the field, before any turn (CI run 51976516744). Five looks at most: a page that stays
 * so is compared as it is.
 */
export async function still(d: Device): Promise<[Buffer, DialogPlaces, Viewport, Part]> {
	let last: DialogPlaces | undefined;
	await until(
		async () => {
			const now = await d.call('dialogPlaces', []);
			const same = !!last && placesTold(now) === placesTold(last);
			last = now;
			if (!same) await delay(300);
			return same;
		},
		(same) => same,
		'a still dialog',
		30_000
	);
	const viewport = await d.call('viewport', []);
	const { devicePixelRatio } = viewport;
	const shown = pictured(viewport, d.info.platform === 'desktop');
	const wide = Math.round(shown * devicePixelRatio);
	const look = () =>
		until(
			() => d.screenshot('viewport'),
			(png) => asWide(png, shown, devicePixelRatio).fits,
			`a picture as wide as the page (${wide} pixels)`,
			20_000,
			300
		);
	let picture = await look();
	for (let looks = 1; looks < 5; looks++) {
		await delay(300);
		const next = await look();
		const same = restored(picture, next).same;
		picture = next;
		if (same) break;
	}
	if (placesTold(await d.call('dialogPlaces', [])) !== placesTold(last!)) return still(d);
	const { rect } = await d.call('inspect', [PIN.dialog]);
	return [picture, last!, viewport, dialogIn(picture, rect ?? [0, 0, 0, 0], viewport)];
}

/**
 * The whole screen and the dialog in it, the page found by its marks: on an iPhone with iOS 27 the page starts
 * 8 pt below the status bar's end, where a picture of the viewport takes it to start, and the dialog compared
 * by that lay 24 px off: a strip of the page above it counted as the dialog's (CI run 52878852159, 0.25%).
 */
export async function onScreen(d: Device): Promise<[Buffer, Part] | undefined> {
	const { rect } = await d.call('inspect', [PIN.dialog]);
	const { visual } = await d.call('viewport', []);
	const seen = await d.pagePlace?.();
	return rect && seen?.place && [seen.png, partAt(rect, visual, seen.place.scale, seen.place)];
}

/** The open dialog in a picture of what the screen shows, by its edges in the page. */
function dialogIn(picture: Buffer, rect: number[], { visual, devicePixelRatio }: Viewport): Part {
	return partAt(rect, visual, asWide(picture, visual.width * visual.scale, devicePixelRatio).scale * visual.scale);
}

/** What has these edges in the page, in a picture where the page starts at `start`. */
function partAt([left, top, right, bottom]: number[], visual: Viewport['visual'], scale: number, start = { left: 0, top: 0 }): Part {
	const at = (n: number) => Math.round(n * scale);
	return {
		left: Math.round(start.left + (left - visual.offsetLeft) * scale),
		top: Math.round(start.top + (top - visual.offsetTop) * scale),
		width: at(right - left),
		height: at(bottom - top),
		corner: at(ROUND)
	};
}

/** How round a dialog's corners are at most, in CSS pixels. */
const ROUND = 32;
