// A macOS runner's screen: its display set, before the browser starts, to the smallest mode it offers
// that holds the windows the suite opens (display.ts screenNeeds), or provisioning fails, naming the
// modes. GitHub's macOS images start at 1024×768, whose 1024×677 below the menu bar holds neither
// a 390×844 phone viewport nor Safari's 1280×800 window: every layer then reported its lowest
// control "not drawn" (run 51154186076, macos-26-msedge and macos-26-safari). Nothing is
// downloaded: CoreGraphics, through the Swift that Xcode puts on the images.
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { run } from '../../core/process.ts';
import { FRAME, screenNeed, screenNeeds, sizeText, type Size, WINDOW } from './display.ts';

/**
 * What macOS keeps of the screen besides the windows, in points: the menu bar (24 to 37 with a
 * notch) and the Dock along the bottom (the images keep it shown, some 70). The start measures the
 * room that is left (Desktop.checkScreen).
 */
export const MAC_RESERVED: Size = { width: 0, height: 37 + 70 };

const SizeSaid = z.object({ width: z.int(), height: z.int() });
const MacMode = z.object({
	/** In points: what the windows and the browser's CSS pixels are measured in. */
	points: SizeSaid,
	pixels: SizeSaid,
	refresh: z.number(),
	usable: z.boolean()
});
type MacMode = z.infer<typeof MacMode>;

/** What scripts/display.swift says. */
export const MacDisplay = z.object({
	modes: z.array(MacMode),
	/** CGCompleteDisplayConfiguration's result; absent where no size was asked for, or no usable mode has it. */
	set: z.int().optional(),
	/** Its mode, after any change. */
	current: MacMode.optional()
});

/** The modes in words, one size per line's worth: for the job's log. */
export function macModesText(modes: readonly MacMode[]): string {
	const seen = new Set<string>();
	const parts: string[] = [];
	for (const m of [...modes].sort((x, y) => x.points.width * x.points.height - y.points.width * y.points.height)) {
		const text = `${sizeText(m.points)} (${sizeText(m.pixels)} pixels${m.usable ? '' : ', not for the desktop'})`;
		if (seen.has(text)) continue;
		seen.add(text);
		parts.push(text);
	}
	return parts.join(', ');
}

/** What the screen must hold, in points: every window the suite opens, the frame and macOS's bars. */
export function macNeed(): Size {
	return screenNeed(screenNeeds(WINDOW, FRAME, 1, MAC_RESERVED));
}

/** The smallest usable mode that holds `need`, in points; none: provisioning fails. */
export function chooseMacMode(modes: readonly MacMode[], need: Size): MacMode | undefined {
	const area = (s: Size) => s.width * s.height;
	return modes
		.filter((m) => m.usable && m.points.width >= need.width && m.points.height >= need.height)
		.sort((a, b) => area(a.points) - area(b.points) || b.pixels.width - a.pixels.width)[0];
}

/** Reads the main display; given a size in points, sets it first (scripts/display.swift). */
async function runSwift(args: string[] = []) {
	const { stdout } = await run('xcrun', ['swift', fileURLToPath(new URL('./scripts/display.swift', import.meta.url)), ...args], { limit: 180_000 });
	return MacDisplay.parse(JSON.parse(stdout));
}

/**
 * Sets the main display to the smallest usable mode that holds the suite's windows, and returns
 * the screen in pixels, which the start checks the browser sees (Desktop.checkScreen) and the
 * evidence records. Fails, listing the modes, where none is big enough or the mode does not take.
 * `target`: its id, which names it in a failure.
 */
export async function macScreen(target: string): Promise<Size> {
	const before = await runSwift();
	const need = macNeed();
	console.log(
		`The display offers ${macModesText(before.modes)}; it is at ${before.current ? `${sizeText(before.current.points)} (${sizeText(before.current.pixels)} pixels)` : 'an unknown mode'}. The suite's windows, the browser's frame and macOS's bars take ${sizeText(need)} points`
	);
	const mode = chooseMacMode(before.modes, need);
	if (!mode)
		throw Error(
			`${target} cannot run on this Mac: no mode of its display holds ${sizeText(need)} points (a 390×844 phone viewport and the 1280×800 window, with the browser's frame and macOS's bars): it offers ${macModesText(before.modes)}`
		);
	const same = (a?: Size, b?: Size) => !!a && !!b && a.width === b.width && a.height === b.height;
	if (same(before.current?.points, mode.points) && same(before.current?.pixels, mode.pixels)) {
		console.log(`The display is at ${sizeText(mode.points)} already`);
		return mode.pixels;
	}
	const after = await runSwift([String(mode.points.width), String(mode.points.height)]);
	if (after.set !== 0 || !same(after.current?.points, mode.points))
		throw Error(
			`${target}: setting the display to ${sizeText(mode.points)} failed (result ${after.set ?? 'none'}); it is at ${after.current ? sizeText(after.current.points) : 'an unknown mode'}`
		);
	console.log(`Display set to ${sizeText(mode.points)} (${sizeText(after.current!.pixels)} pixels)`);
	return after.current!.pixels;
}
