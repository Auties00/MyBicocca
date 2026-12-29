// A macOS runner's screen: its display set, before the browser starts, to the smallest mode it offers
// that holds the windows the suite opens (display.ts screenNeeds), or provisioning fails, naming the
// modes. GitHub's macOS images start at 1024×768, whose 1024×677 below the menu bar holds neither
// a 390×844 phone viewport nor Safari's 1280×800 window: every layer then reported its lowest
// control "not drawn" (run 51154186076, macos-26-msedge and macos-26-safari). Nothing is
// downloaded: CoreGraphics, through the Swift that Xcode puts on the images.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FRAME, screenNeed, screenNeeds, sizeText, type Size, WINDOW } from './display.ts';

/**
 * What macOS keeps of the screen besides the windows, in points: the menu bar (24 to 37 with a
 * notch) and the Dock along the bottom (the images keep it shown, some 70). The start measures the
 * room that is left (Desktop.checkScreen).
 */
export const MAC_RESERVED: Size = { width: 0, height: 37 + 70 };

/**
 * Lists the main display's modes (`mode WxH PWxPH refresh usable`, sizes in points, then pixels),
 * its current one (`current WxH PWxPH`) and, given a size in points, sets the usable mode of that
 * size with the most pixels (`set N`, CGCompleteDisplayConfiguration's result, then `after`).
 */
export const MAC_DISPLAY_SWIFT = `import CoreGraphics
import Foundation
let display = CGMainDisplayID()
let options = [kCGDisplayShowDuplicateLowResolutionModes: kCFBooleanTrue] as CFDictionary
let modes = (CGDisplayCopyAllDisplayModes(display, options) as? [CGDisplayMode]) ?? []
for m in modes {
	print("mode \\(m.width)x\\(m.height) \\(m.pixelWidth)x\\(m.pixelHeight) \\(m.refreshRate) \\(m.isUsableForDesktopGUI() ? 1 : 0)")
}
if let m = CGDisplayCopyDisplayMode(display) {
	print("current \\(m.width)x\\(m.height) \\(m.pixelWidth)x\\(m.pixelHeight)")
}
let args = CommandLine.arguments
if args.count >= 3, let w = Int(args[1]), let h = Int(args[2]) {
	let fitting = modes.filter { $0.width == w && $0.height == h && $0.isUsableForDesktopGUI() }
	if let mode = fitting.max(by: { $0.pixelWidth < $1.pixelWidth }) {
		var config: CGDisplayConfigRef?
		CGBeginDisplayConfiguration(&config)
		CGConfigureDisplayWithDisplayMode(config, display, mode, nil)
		print("set \\(CGCompleteDisplayConfiguration(config, .permanently).rawValue)")
	} else {
		print("set none")
	}
	if let m = CGDisplayCopyDisplayMode(display) {
		print("after \\(m.width)x\\(m.height) \\(m.pixelWidth)x\\(m.pixelHeight)")
	}
}
`;

export interface MacMode {
	/** In points: what the windows and the browser's CSS pixels are measured in. */
	points: Size;
	pixels: Size;
	refresh: number;
	usable: boolean;
}

export interface MacDisplay {
	modes: MacMode[];
	current?: { points: Size; pixels: Size };
	/** CGCompleteDisplayConfiguration's result, or `none` where no usable mode had the size. */
	set?: number | 'none';
	after?: { points: Size; pixels: Size };
}

const pair = (text: string): Size | undefined => {
	const m = /^(\d+)x(\d+)$/.exec(text);
	return m ? { width: Number(m[1]), height: Number(m[2]) } : undefined;
};

/** The Swift script's output. */
export function parseMacDisplay(out: string): MacDisplay {
	const display: MacDisplay = { modes: [] };
	for (const line of out.split(/\r?\n/)) {
		const [kind, a = '', b = '', refresh = '0', usable = '0'] = line.trim().split(/\s+/);
		const points = pair(a);
		const pixels = pair(b);
		if (kind === 'mode' && points && pixels)
			display.modes.push({ points, pixels, refresh: Number(refresh), usable: usable === '1' });
		else if ((kind === 'current' || kind === 'after') && points && pixels) display[kind] = { points, pixels };
		else if (kind === 'set') display.set = a === 'none' ? 'none' : Number(a);
	}
	return display;
}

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

function runSwift(args: string[] = []): MacDisplay {
	const folder = mkdtempSync(join(tmpdir(), 'ci-display-'));
	try {
		const file = join(folder, 'display.swift');
		writeFileSync(file, MAC_DISPLAY_SWIFT);
		const done = spawnSync('xcrun', ['swift', file, ...args], { encoding: 'utf8', timeout: 180_000 });
		if (done.error) throw done.error;
		if (done.status !== 0)
			throw Error(`The display script failed (${done.status}): ${(done.stderr || done.stdout).trim().slice(-800)}`);
		return parseMacDisplay(done.stdout);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/**
 * Sets the main display to the smallest usable mode that holds the suite's windows, and returns
 * the screen in pixels, which the start checks the browser sees (Desktop.checkScreen) and the
 * evidence records. Fails, listing the modes, where none is big enough or the mode does not take.
 */
/** Sets the Mac's display for a target (its id names it in a failure) and returns its size in pixels. */
export function macScreen(target: string): Size {
	const before = runSwift();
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
	const after = runSwift([String(mode.points.width), String(mode.points.height)]);
	if (after.set !== 0 || !same(after.after?.points, mode.points))
		throw Error(
			`${target}: setting the display to ${sizeText(mode.points)} failed (result ${after.set}); it is at ${after.after ? sizeText(after.after.points) : 'an unknown mode'}`
		);
	console.log(`Display set to ${sizeText(mode.points)} (${sizeText(after.after!.pixels)} pixels)`);
	return after.after!.pixels;
}
