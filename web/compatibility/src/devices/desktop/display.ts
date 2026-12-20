// The screen a desktop browser needs, and a Windows runner's display: the modes its adapter offers,
// the one provisioning sets for the target's window and the viewports drawn in it, and the reading
// back. provision.ts sets it once per job (and processes.ts sizes Linux's virtual screen the same
// way); device.ts names what does not fit when a configuration's screen cannot hold it.
import { spawnSync } from 'node:child_process';
import { DESKTOP, LANDSCAPE, PHONE } from '../../config/boxes.ts';

export interface Size {
	width: number;
	height: number;
}

/**
 * A desktop browser's usual window, frame included: WebDriver's window rect is the outer window, in
 * the CSS pixels of the browser's scaling.
 */
export const WINDOW: Size = { width: 1280, height: 800 };

/** The screen pixels a window takes at a scaling: the browser draws its CSS pixels that much larger. */
export function windowNeed(window: Size, scale: number): Size {
	return { width: Math.ceil(window.width * scale), height: Math.ceil(window.height * scale) };
}

export const sizeText = (s: Size) => `${s.width}×${s.height}`;

/** Where a viewport starts in its window, in CSS pixels: the browser's frame and bars. */
export interface Bars {
	left: number;
	top: number;
}

/**
 * The viewports the suite proves drawn on the screen: a layer's lowest control is found in a still
 * of the screen at a phone, a phone turned and a desktop window (suite/areas/layers.ts), and the
 * dialog's Send at a phone (suite/areas/dialogs.ts). Other sizes (a tablet 1180 high, 4K screens,
 * what zoom leaves) are only laid out and audited: their windows grow as far as the screen allows.
 */
export const ON_SCREEN: readonly Size[] = [PHONE, LANDSCAPE, DESKTOP].map(([width, height]) => ({
	width,
	height
}));

/**
 * What a browser's frame and bars add to its viewport, in CSS pixels: as wide as at the left on the
 * right, and below as at the side (the window's rect less the page, measured at start, is no more
 * precise than that).
 */
export function frameOf(bars: Bars): Size {
	return { width: 2 * bars.left, height: bars.top + bars.left };
}

/** The window that shows a viewport whole: the viewport, and the frame and bars around it. */
export function windowFor(viewport: Size, frame: Size): Size {
	return {
		width: Math.ceil(viewport.width + frame.width),
		height: Math.ceil(viewport.height + frame.height)
	};
}

/**
 * The frame and bars provisioning allows for before any browser has started, in CSS pixels. Edge
 * measures 24 and 126 at start on Windows 11 (92 on a page, without the favourites bar of its new
 * tab page), Firefox 13 and 92; the rest is room for other browsers' and systems' own (Opera's
 * sidebar and Vivaldi's panel bar beside the page, Vivaldi's status bar below it). Each start
 * measures the browser's and checks that the screen holds what they take (Desktop.checkScreen).
 */
export const FRAME: Size = { width: 80, height: 152 };

/** A window or viewport the screen must hold, and the screen pixels that takes. */
export interface Need {
	what: string;
	size: Size;
}

/**
 * Every window the screen must hold, in its pixels at a scaling: the usual window, and the window of
 * each viewport drawn on the screen within the browser's frame and bars. `reserved` is what the
 * system keeps of the screen (the taskbar), in screen pixels.
 */
export function screenNeeds(
	usual: Size,
	frame: Size,
	scale: number,
	reserved: Size = { width: 0, height: 0 }
): Need[] {
	const at = (s: Size) => {
		const n = windowNeed(s, scale);
		return { width: n.width + reserved.width, height: n.height + reserved.height };
	};
	return [
		{ what: `the ${sizeText(usual)} window`, size: at(usual) },
		...ON_SCREEN.map((v) => {
			const window = windowFor(v, frame);
			return {
				what: `a ${sizeText(v)} viewport (a ${sizeText(window)} window)`,
				size: at(window)
			};
		})
	];
}

/** The smallest screen that holds every need. */
export function screenNeed(needs: readonly Need[]): Size {
	return {
		width: Math.max(...needs.map((n) => n.size.width)),
		height: Math.max(...needs.map((n) => n.size.height))
	};
}

/** The needs a screen does not hold, in words, with what each takes; empty when it holds them all. */
export function unheld(needs: readonly Need[], screen: Size, slack = 0): string[] {
	return needs
		.filter((n) => n.size.width > screen.width + slack || n.size.height > screen.height + slack)
		.map((n) => `${n.what} takes ${sizeText(n.size)}`);
}

/** Sizes as a log reads them, smallest first. */
export function sizesText(list: readonly Size[]): string {
	return [...list]
		.sort((a, b) => a.width * a.height - b.width * b.height || a.width - b.width)
		.map(sizeText)
		.join(', ');
}

/**
 * The mode to set for a window that takes `need`: the smallest offered that holds it (a larger
 * screen only costs films and stills), else the largest offered, with `fits` false so that the
 * configuration fails at start rather than running in a window the screen clips.
 */
export function chooseMode(offered: readonly Size[], need: Size): { mode: Size; fits: boolean } {
	if (!offered.length) throw Error('The display offers no mode');
	const area = (s: Size) => s.width * s.height;
	const byArea = [...offered].sort((a, b) => area(a) - area(b) || a.width - b.width);
	const fitting = byArea.find((m) => m.width >= need.width && m.height >= need.height);
	return fitting ? { mode: fitting, fits: true } : { mode: byArea.at(-1)!, fits: false };
}

/** What ChangeDisplaySettingsEx's DISP_CHANGE_* results mean. */
const CHANGE: Record<number, string> = {
	0: 'DISP_CHANGE_SUCCESSFUL',
	1: 'DISP_CHANGE_RESTART: the computer must restart for the mode to take',
	[-1]: 'DISP_CHANGE_FAILED: the display driver failed the mode',
	[-2]: 'DISP_CHANGE_BADMODE: the display does not offer the mode',
	[-3]: 'DISP_CHANGE_NOTUPDATED: the settings could not be written to the registry',
	[-4]: 'DISP_CHANGE_BADFLAGS: invalid flags',
	[-5]: 'DISP_CHANGE_BADPARAM: invalid parameter or flags',
	[-6]: 'DISP_CHANGE_BADDUALVIEW: the system is DualView capable'
};

export function changeMeaning(code: number): string {
	return CHANGE[code] ?? 'an undocumented result';
}

/**
 * A PowerShell script that prints the modes the primary display offers (`offered WxH WxH …`), its
 * resolution (`current WxH`) and what the taskbar leaves of it (`work WxH`), last. Given a size, it first sets the offered mode of that size,
 * keeping the colour depth and refresh rate where it can, and prints ChangeDisplaySettingsEx's
 * result (`set N`). user32 through P/Invoke, which client Windows has too (Set-DisplayResolution is
 * Windows Server's alone, and windows-11-arm is a client system). The work is in C#: PowerShell
 * copies a struct where its fields are set.
 */
export function displayScript(size?: Size): string {
	return `$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class CiDisplay {
	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
	struct DEVMODE {
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
		public short dmSpecVersion; public short dmDriverVersion; public short dmSize; public short dmDriverExtra;
		public int dmFields; public int dmPositionX; public int dmPositionY;
		public int dmDisplayOrientation; public int dmDisplayFixedOutput;
		public short dmColor; public short dmDuplex; public short dmYResolution; public short dmTTOption; public short dmCollate;
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
		public short dmLogPixels; public int dmBitsPerPel; public int dmPelsWidth; public int dmPelsHeight;
		public int dmDisplayFlags; public int dmDisplayFrequency; public int dmICMMethod; public int dmICMIntent;
		public int dmMediaType; public int dmDitherType; public int dmReserved1; public int dmReserved2;
		public int dmPanningWidth; public int dmPanningHeight;
	}
	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	static extern bool EnumDisplaySettings(string device, int mode, ref DEVMODE dm);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	static extern int ChangeDisplaySettingsEx(string device, ref DEVMODE dm, IntPtr hwnd, int flags, IntPtr param);
	[StructLayout(LayoutKind.Sequential)]
	struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
	[DllImport("user32.dll")]
	static extern bool SystemParametersInfo(int action, int param, ref RECT rect, int winIni);
	const int ENUM_CURRENT_SETTINGS = -1;
	static bool Mode(int index, out DEVMODE dm) {
		dm = new DEVMODE();
		dm.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
		return EnumDisplaySettings(null, index, ref dm);
	}
	static string Text(DEVMODE dm) { return dm.dmPelsWidth + "x" + dm.dmPelsHeight; }
	public static string Current() {
		DEVMODE dm;
		if (!Mode(ENUM_CURRENT_SETTINGS, out dm)) throw new InvalidOperationException("EnumDisplaySettings failed");
		return Text(dm);
	}
	// SPI_GETWORKAREA: the primary screen less the taskbar.
	public static string Work() {
		RECT r = new RECT();
		if (!SystemParametersInfo(0x30, 0, ref r, 0)) throw new InvalidOperationException("SystemParametersInfo failed");
		return (r.Right - r.Left) + "x" + (r.Bottom - r.Top);
	}
	public static string Offered() {
		List<string> seen = new List<string>();
		DEVMODE dm;
		for (int i = 0; Mode(i, out dm); i++) if (!seen.Contains(Text(dm))) seen.Add(Text(dm));
		return string.Join(" ", seen.ToArray());
	}
	public static int Set(int width, int height) {
		DEVMODE now, dm, best = new DEVMODE();
		if (!Mode(ENUM_CURRENT_SETTINGS, out now)) throw new InvalidOperationException("EnumDisplaySettings failed");
		int bestScore = -1;
		for (int i = 0; Mode(i, out dm); i++) {
			if (dm.dmPelsWidth != width || dm.dmPelsHeight != height) continue;
			int score = (dm.dmBitsPerPel == now.dmBitsPerPel ? 2 : 0) + (dm.dmDisplayFrequency == now.dmDisplayFrequency ? 1 : 0);
			if (score > bestScore) { best = dm; bestScore = score; }
		}
		// DISP_CHANGE_BADMODE: no such mode.
		if (bestScore < 0) return -2;
		// DM_BITSPERPEL | DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY
		best.dmFields = 0x40000 | 0x80000 | 0x100000 | 0x400000;
		// CDS_UPDATEREGISTRY | CDS_GLOBAL
		return ChangeDisplaySettingsEx(null, ref best, IntPtr.Zero, 0x1 | 0x8, IntPtr.Zero);
	}
}
'@
"offered $([CiDisplay]::Offered())"
${size ? `"set $([CiDisplay]::Set(${size.width}, ${size.height}))"\n` : ''}"current $([CiDisplay]::Current())"
"work $([CiDisplay]::Work())"`;
}

export interface Display {
	/** Every size the display offers, the current one included. */
	offered: Size[];
	/** Its resolution, after any change. */
	current: Size;
	/** What the taskbar leaves of it, when the script told. */
	work?: Size;
	/** ChangeDisplaySettingsEx's result, when a size was set. */
	set?: number;
}

const SIZE = /^(\d+)x(\d+)$/;

/** What a display script printed. */
export function parseDisplay(out: string): Display | undefined {
	const lines = new Map(
		out
			.split(/\r?\n/)
			.map((l) => l.trim().match(/^(offered|set|current|work)\b\s*(.*)$/))
			.filter((m) => m !== null)
			.map((m) => [m[1], m[2]])
	);
	const size = (text: string) => {
		const m = text.match(SIZE);
		return m ? { width: Number(m[1]), height: Number(m[2]) } : undefined;
	};
	const current = size(lines.get('current') ?? '');
	if (!current) return undefined;
	const offered = (lines.get('offered') ?? '')
		.split(/\s+/)
		.map(size)
		.filter((s) => s !== undefined);
	if (!offered.some((s) => s.width === current.width && s.height === current.height))
		offered.push(current);
	const set = lines.get('set');
	const work = size(lines.get('work') ?? '');
	return { offered, current, ...(set !== undefined && { set: Number(set) }), ...(work && { work }) };
}

/** What the system keeps of the screen for the taskbar, in its pixels: none when the script did not tell. */
export function reservedOf(display: Display): Size {
	const work = display.work ?? display.current;
	return {
		width: Math.max(0, display.current.width - work.width),
		height: Math.max(0, display.current.height - work.height)
	};
}

/** Runs a display script: reading only, unless a size is given. */
export function readDisplay(size?: Size): Display {
	const done = spawnSync(
		'powershell',
		['-NoProfile', '-NonInteractive', '-Command', displayScript(size)],
		{ encoding: 'utf8' }
	);
	if (done.error) throw done.error;
	const display = parseDisplay(done.stdout);
	if (done.status !== 0 || !display)
		throw Error(
			`The display script failed (${done.status}): ${(done.stderr || done.stdout).trim().slice(-800)}`
		);
	return display;
}

let offered: string | undefined;

/** The modes this machine's display offers, in words, read once: for messages. */
export function offeredModes(): string {
	if (offered === undefined) {
		try {
			offered = sizesText(readDisplay().offered);
		} catch (error) {
			offered = `unknown (${(error as Error).message})`;
		}
	}
	return offered;
}
