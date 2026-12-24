// The screen a desktop browser needs, and a Windows runner's display: the modes its adapter offers,
// the one provisioning sets for the target's window and the viewports drawn in it, and the reading
// back. provision.ts sets it once per job (and processes.ts sizes Linux's virtual screen in the same
// way, with more room for the bars: linuxScreen); device.ts names what does not fit when a
// configuration's screen cannot hold it. The virtual display that takes the hosted one's place has
// its modes, settings, scaling steps and scripts here; virtualDisplay.ts installs and sets it.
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
 * The bars from a window's rect and the page it shows at its own size (no viewport emulated): as wide
 * at the left as on the right, and below as at the side, the rest above. With only the page's height
 * known (a width emulated), the side keeps the width measured before.
 */
export function barsOf(rect: Size, page: { width?: number; height: number }, side?: number): Bars {
	const left = page.width === undefined ? (side ?? 0) : Math.max(0, (rect.width - page.width) / 2);
	return { left, top: Math.max(0, rect.height - page.height - left) };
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

/**
 * The modes a virtual display may be given: panels laptops and monitors ship with, so that a scaled
 * target sees a screen people have at that scaling (2560×1440 at 125%, 2880×1800 at 150%).
 */
export const PANELS: readonly Size[] = [
	'1920x1080',
	'1920x1200',
	'2560x1440',
	'2560x1600',
	'2880x1800',
	'3200x1800',
	'3840x2160',
	'3840x2400'
].map((text) => {
	const [width, height] = text.split('x').map(Number);
	return { width: width!, height: height! };
});

/**
 * The taskbar's height in Windows 11's own pixels at 100% (Windows Server 2022's is 40): what the
 * virtual display's modes allow for before the taskbar exists to be measured. Provisioning measures
 * it once Windows is at the target's scaling, and the start checks what it takes.
 */
export const TASKBAR = 48;

/**
 * The modes to give the virtual display for a target at `scale`: the smallest panel that holds every
 * need at that scaling, the taskbar scaled with the system, and 1920×1080, the hosted display's
 * largest, which Windows starts the virtual display at.
 */
export function virtualModes(scale: number): Size[] {
	const reserved = { width: 0, height: Math.ceil(TASKBAR * scale) };
	const need = screenNeed(screenNeeds(WINDOW, FRAME, scale, reserved));
	const { mode, fits } = chooseMode(PANELS, need);
	if (!fits) throw Error(`No panel holds ${sizeText(need)} at ${Math.round(scale * 100)}%`);
	const base = PANELS[0]!;
	return mode.width === base.width && mode.height === base.height ? [base] : [base, mode];
}

/**
 * The frame and bars Linux's virtual screen allows for, in CSS pixels: twice FRAME. A Windows
 * runner's display is bounded by the modes it offers. Xvfb's screen belongs to the suite, and a
 * larger one only costs films and stills, so it leaves room for bars no one has measured yet. Brave
 * 159 on Ubuntu 24.04 measured 171 at the top (CI run 50716138970), more than FRAME's 152: its tab
 * strip and toolbar, with an information bar or two below them. A bookmarks bar, another information
 * bar, Vivaldi's status bar or Opera's and Vivaldi's side panels can each add some 30 to 50 more.
 * Each start still measures the browser's bars and checks that the screen holds what they take
 * (Desktop.checkScreen).
 */
export const LINUX_FRAME: Size = { width: 2 * FRAME.width, height: 2 * FRAME.height };

/**
 * The size of Linux's virtual screen: the smallest panel that holds every need with LINUX_FRAME
 * allowed for (1920×1200, which leaves 356 pixels above a phone's viewport). Linux desktops run at
 * 100%, and Xvfb has no taskbar.
 */
export function linuxScreen(): Size {
	const need = screenNeed(screenNeeds(WINDOW, LINUX_FRAME, 1));
	const { mode, fits } = chooseMode(PANELS, need);
	if (!fits) throw Error(`No panel holds ${sizeText(need)}`);
	return mode;
}

/**
 * The Virtual Display Driver's settings with the given modes as its only resolutions: the driver
 * offers exactly the resolutions its settings list, read once as it starts.
 */
export function virtualSettings(template: string, modes: readonly Size[]): string {
	const blocks = template.match(/<resolutions>[\s\S]*?<\/resolutions>/g) ?? [];
	if (blocks.length !== 1)
		throw Error(`The driver's settings have ${blocks.length} <resolutions> blocks, not one`);
	const entries = modes.map(
		(m) =>
			`\t\t<resolution>\n\t\t\t<width>${m.width}</width>\n\t\t\t<height>${m.height}</height>\n\t\t\t<refresh_rate>60</refresh_rate>\n\t\t</resolution>`
	);
	return template.replace(blocks[0]!, `<resolutions>\n${entries.join('\n')}\n\t</resolutions>`);
}

/**
 * Windows' scaling steps, in percent. DisplayConfigGetDeviceInfo's DPI scale (type -3) gives the
 * minimum, current and maximum as steps from the one Windows recommends for the display, which is
 * therefore step `-min`; DisplayConfigSetDeviceInfo (type -4) takes a step from it.
 */
export const SCALE_STEPS = [100, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500] as const;

/** The scaling the display has, in percent, from what DisplayConfigGetDeviceInfo gives. */
export function scalePercent(range: ScaleRange): number | undefined {
	return SCALE_STEPS[range.current - range.min];
}

/** The step to set for a scaling in percent, or why the display does not offer it. */
export function scaleStep(percent: number, range: ScaleRange): number {
	const index = (SCALE_STEPS as readonly number[]).indexOf(percent);
	if (index < 0) throw Error(`Windows has no ${percent}% scaling (${SCALE_STEPS.join(', ')})`);
	const step = index + range.min;
	if (step > range.max)
		throw Error(
			`The display offers ${SCALE_STEPS[0]}% to ${SCALE_STEPS[Math.min(SCALE_STEPS.length - 1, range.max - range.min)]}% scaling, not ${percent}%`
		);
	return step;
}

/** A display's scaling, in steps from the one Windows recommends for it. */
export interface ScaleRange {
	min: number;
	current: number;
	max: number;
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

/** user32's DEVMODE, for the display scripts' C#. */
const DEVMODE = `	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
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
	}`;

/**
 * Makes the script's thread per-monitor DPI aware (DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2):
 * Windows scales what a process unaware of DPI reads of a scaled display down to 96 dpi, so that
 * the work area would come out in the scaled pixels rather than the screen's.
 */
const AWARE = `	[DllImport("user32.dll")]
	static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
	static void Aware() { SetThreadDpiAwarenessContext(new IntPtr(-4)); }`;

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
${DEVMODE}
	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	static extern bool EnumDisplaySettings(string device, int mode, ref DEVMODE dm);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	static extern int ChangeDisplaySettingsEx(string device, ref DEVMODE dm, IntPtr hwnd, int flags, IntPtr param);
	[StructLayout(LayoutKind.Sequential)]
	struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
	[DllImport("user32.dll")]
	static extern bool SystemParametersInfo(int action, int param, ref RECT rect, int winIni);
${AWARE}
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
		Aware();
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

/**
 * The hosted display's mode for a target at `scale`: the smallest it offers that holds every need
 * besides its taskbar (chooseMode), with the needs and the taskbar, for the log and the message of a
 * screen that does not hold them.
 */
export function hostedMode(display: Display, scale: number): { mode: Size; fits: boolean; needs: Need[]; reserved: Size } {
	// The taskbar keeps its pixels whatever the mode: the browser is scaled, the system is not.
	const reserved = reservedOf(display);
	const needs = screenNeeds(WINDOW, FRAME, scale, reserved);
	return { ...chooseMode(display.offered, screenNeed(needs)), needs, reserved };
}

/**
 * Whether a Windows runner whose hosted display is `display` needs the virtual display for a target
 * at `scale`. Windows stays at 100% on the hosted display, so a scaled target always does (it is to
 * see Windows at its own scaling); a target at 100% only where none of the hosted display's modes
 * holds it.
 */
export function needsVirtual(display: Display, scale: number): boolean {
	return scale !== 1 || !hostedMode(display, scale).fits;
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

/** What a virtual display script does before reading the displays. */
export type VirtualStep = { mode: Size } | { scale: number } | undefined;

/**
 * A PowerShell script that reads the displays as provisioning a virtual display needs them: every
 * adapter (`device name|description|StateFlags|WxH`), the virtual one (`virtual name`), the active
 * paths (`paths N`), the virtual one's modes (`offered`, `current`), and, with a single active path,
 * its scaling (`scale min current max`, steps from the recommended), the primary monitor's DPI as
 * a per-monitor aware thread reads it (`dpi N`) and the work area (`work WxH`). Given a mode, it
 * first sets it on the virtual display (`set N`, ChangeDisplaySettingsEx's result); given a step,
 * the scaling of the one active display (`scaled N`, DisplayConfigSetDeviceInfo's). The calls are
 * the ones hosted windows-2025 and windows-11-arm runners took in an experiment: the mode by device
 * name with CDS_UPDATEREGISTRY alone, the scaling through the undocumented DPI types -3 and -4,
 * which take effect at once, without signing out.
 */
export function virtualScript(step?: VirtualStep): string {
	const before =
		step && 'mode' in step
			? `"set $([CiVirtual]::Set($v, ${step.mode.width}, ${step.mode.height}))"\n`
			: step && 'scale' in step
				? `"scaled $([CiVirtual]::SetScale(${step.scale}))"\n`
				: '';
	return `$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class CiVirtual {
${DEVMODE}
	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
	struct DISPLAY_DEVICE {
		public int cb;
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceString;
		public int StateFlags;
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceID;
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string DeviceKey;
	}
	[StructLayout(LayoutKind.Sequential)] struct LUID { public uint Low; public int High; }
	[StructLayout(LayoutKind.Sequential)] struct PATH_SOURCE { public LUID adapterId; public uint id; public uint modeInfoIdx; public uint statusFlags; }
	[StructLayout(LayoutKind.Sequential)] struct PATH_TARGET { public LUID adapterId; public uint id; public uint modeInfoIdx; public uint outputTechnology; public uint rotation; public uint scaling; public uint refreshNum; public uint refreshDen; public uint scanLineOrdering; public int targetAvailable; public uint statusFlags; }
	[StructLayout(LayoutKind.Sequential)] struct PATH { public PATH_SOURCE sourceInfo; public PATH_TARGET targetInfo; public uint flags; }
	[StructLayout(LayoutKind.Explicit, Size = 64)] struct MODE { [FieldOffset(0)] public uint infoType; }
	[StructLayout(LayoutKind.Sequential)] struct HEADER { public int type; public uint size; public LUID adapterId; public uint id; }
	[StructLayout(LayoutKind.Sequential)] struct GET_SCALE { public HEADER header; public int min; public int current; public int max; }
	[StructLayout(LayoutKind.Sequential)] struct SET_SCALE { public HEADER header; public int step; }
	[StructLayout(LayoutKind.Sequential)] struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	static extern bool EnumDisplayDevices(string device, uint index, ref DISPLAY_DEVICE dd, uint flags);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	static extern bool EnumDisplaySettings(string device, int mode, ref DEVMODE dm);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)]
	static extern int ChangeDisplaySettingsEx(string device, ref DEVMODE dm, IntPtr hwnd, int flags, IntPtr param);
	[DllImport("user32.dll")]
	static extern int GetDisplayConfigBufferSizes(uint flags, out uint paths, out uint modes);
	[DllImport("user32.dll")]
	static extern int QueryDisplayConfig(uint flags, ref uint paths, [Out] PATH[] p, ref uint modes, [Out] MODE[] m, IntPtr topology);
	[DllImport("user32.dll")]
	static extern int DisplayConfigGetDeviceInfo(ref GET_SCALE get);
	[DllImport("user32.dll")]
	static extern int DisplayConfigSetDeviceInfo(ref SET_SCALE set);
	[DllImport("user32.dll")]
	static extern IntPtr MonitorFromPoint(long point, uint flags);
	[DllImport("shcore.dll")]
	static extern int GetDpiForMonitor(IntPtr monitor, int type, out uint x, out uint y);
	[DllImport("user32.dll")]
	static extern bool SystemParametersInfo(int action, int param, ref RECT rect, int winIni);
${AWARE}
	static List<DISPLAY_DEVICE> Adapters() {
		List<DISPLAY_DEVICE> all = new List<DISPLAY_DEVICE>();
		for (uint i = 0; ; i++) {
			DISPLAY_DEVICE d = new DISPLAY_DEVICE();
			d.cb = Marshal.SizeOf(typeof(DISPLAY_DEVICE));
			if (!EnumDisplayDevices(null, i, ref d, 0)) return all;
			all.Add(d);
		}
	}
	static bool Mode(string device, int index, out DEVMODE dm) {
		dm = new DEVMODE();
		dm.dmSize = (short)Marshal.SizeOf(typeof(DEVMODE));
		return EnumDisplaySettings(device, index, ref dm);
	}
	public static string Current(string device) {
		DEVMODE dm;
		return Mode(device, -1, out dm) ? dm.dmPelsWidth + "x" + dm.dmPelsHeight : "-";
	}
	public static string Devices() {
		List<string> lines = new List<string>();
		foreach (DISPLAY_DEVICE d in Adapters())
			lines.Add("device " + d.DeviceName + "|" + d.DeviceString + "|" + d.StateFlags + "|" + Current(d.DeviceName));
		return string.Join("\\n", lines.ToArray());
	}
	public static string Virtual() {
		foreach (DISPLAY_DEVICE d in Adapters())
			if (d.DeviceString.IndexOf("Virtual Display", StringComparison.OrdinalIgnoreCase) >= 0) return d.DeviceName;
		return "";
	}
	public static string Offered(string device) {
		List<string> seen = new List<string>();
		DEVMODE dm;
		for (int i = 0; Mode(device, i, out dm); i++) {
			string text = dm.dmPelsWidth + "x" + dm.dmPelsHeight;
			if (!seen.Contains(text)) seen.Add(text);
		}
		return string.Join(" ", seen.ToArray());
	}
	public static int Set(string device, int width, int height) {
		DEVMODE dm;
		if (!Mode(device, -1, out dm)) throw new InvalidOperationException("EnumDisplaySettings failed for " + device);
		dm.dmPelsWidth = width;
		dm.dmPelsHeight = height;
		// DM_PELSWIDTH | DM_PELSHEIGHT, CDS_UPDATEREGISTRY
		dm.dmFields = 0x80000 | 0x100000;
		return ChangeDisplaySettingsEx(device, ref dm, IntPtr.Zero, 0x1, IntPtr.Zero);
	}
	// QDC_ONLY_ACTIVE_PATHS
	static PATH[] Paths() {
		uint np, nm;
		int r = GetDisplayConfigBufferSizes(2, out np, out nm);
		if (r != 0) throw new InvalidOperationException("GetDisplayConfigBufferSizes returned " + r);
		PATH[] p = new PATH[np];
		MODE[] m = new MODE[nm];
		r = QueryDisplayConfig(2, ref np, p, ref nm, m, IntPtr.Zero);
		if (r != 0) throw new InvalidOperationException("QueryDisplayConfig returned " + r);
		Array.Resize(ref p, (int)np);
		return p;
	}
	public static int PathCount() { return Paths().Length; }
	static HEADER Header(int type, int size) {
		PATH[] p = Paths();
		if (p.Length != 1) throw new InvalidOperationException(p.Length + " active displays, not one");
		HEADER h = new HEADER();
		h.type = type;
		h.size = (uint)size;
		h.adapterId = p[0].sourceInfo.adapterId;
		h.id = p[0].sourceInfo.id;
		return h;
	}
	public static string Scale() {
		GET_SCALE g = new GET_SCALE();
		g.header = Header(-3, Marshal.SizeOf(typeof(GET_SCALE)));
		int r = DisplayConfigGetDeviceInfo(ref g);
		if (r != 0) throw new InvalidOperationException("DisplayConfigGetDeviceInfo returned " + r);
		return g.min + " " + g.current + " " + g.max;
	}
	public static int SetScale(int step) {
		SET_SCALE s = new SET_SCALE();
		s.header = Header(-4, Marshal.SizeOf(typeof(SET_SCALE)));
		s.step = step;
		return DisplayConfigSetDeviceInfo(ref s);
	}
	// The monitor at 0,0 (MONITOR_DEFAULTTOPRIMARY), its effective DPI (MDT_EFFECTIVE_DPI).
	public static uint Dpi() {
		Aware();
		uint x, y;
		int r = GetDpiForMonitor(MonitorFromPoint(0, 1), 0, out x, out y);
		if (r != 0) throw new InvalidOperationException("GetDpiForMonitor returned " + r);
		return x;
	}
	// SPI_GETWORKAREA: the primary screen less the taskbar.
	public static string Work() {
		Aware();
		RECT r = new RECT();
		if (!SystemParametersInfo(0x30, 0, ref r, 0)) throw new InvalidOperationException("SystemParametersInfo failed");
		return (r.Right - r.Left) + "x" + (r.Bottom - r.Top);
	}
}
'@
$v = [CiVirtual]::Virtual()
[CiVirtual]::Devices()
if ($v) { "virtual $v" }
${before ? `if (-not $v) { throw 'No virtual display' }\n${before}` : ''}$paths = [CiVirtual]::PathCount()
"paths $paths"
if ($v) {
	"offered $([CiVirtual]::Offered($v))"
	"current $([CiVirtual]::Current($v))"
}
if ($paths -eq 1) { "scale $([CiVirtual]::Scale())" }
"dpi $([CiVirtual]::Dpi())"
"work $([CiVirtual]::Work())"`;
}

/** An adapter as EnumDisplayDevices tells it. */
export interface Adapter {
	name: string;
	description: string;
	/** DISPLAY_DEVICE_ATTACHED_TO_DESKTOP 0x1, DISPLAY_DEVICE_PRIMARY_DEVICE 0x4, … */
	flags: number;
	/** Its resolution; absent when it has none (not part of the desktop). */
	size?: Size;
}

/** What a virtual display script printed. */
export interface VirtualState {
	adapters: Adapter[];
	/** The virtual display's device name, once it exists. */
	virtual?: string;
	/** The active display paths. */
	paths: number;
	/** The virtual display's modes and resolution. */
	offered: Size[];
	current?: Size;
	/** With one active display: its scaling. */
	scale?: ScaleRange;
	/** The primary monitor's effective DPI. */
	dpi?: number;
	work?: Size;
	/** ChangeDisplaySettingsEx's result, when a mode was set. */
	set?: number;
	/** DisplayConfigSetDeviceInfo's result, when a scaling was set. */
	scaled?: number;
}

const ATTACHED = 0x1;
const PRIMARY = 0x4;

export function parseVirtual(out: string): VirtualState {
	const size = (text: string | undefined) => {
		const m = text?.match(SIZE);
		return m ? { width: Number(m[1]), height: Number(m[2]) } : undefined;
	};
	const state: VirtualState = { adapters: [], paths: 0, offered: [] };
	for (const line of out.split(/\r?\n/)) {
		const [, key, value = ''] = line.trim().match(/^(\w+)\s+(.*)$/) ?? [];
		if (key === 'device') {
			const [name = '', description = '', flags, at] = value.split('|');
			const resolution = size(at);
			state.adapters.push({
				name,
				description,
				flags: Number(flags),
				...(resolution && { size: resolution })
			});
		} else if (key === 'virtual') state.virtual = value;
		else if (key === 'paths') state.paths = Number(value);
		else if (key === 'offered')
			state.offered = value
				.split(/\s+/)
				.map(size)
				.filter((s) => s !== undefined);
		else if (key === 'current') state.current = size(value);
		else if (key === 'scale') {
			const [min, current, max] = value.split(/\s+/).map(Number);
			state.scale = { min: min!, current: current!, max: max! };
		} else if (key === 'dpi') state.dpi = Number(value);
		else if (key === 'work') state.work = size(value);
		else if (key === 'set') state.set = Number(value);
		else if (key === 'scaled') state.scaled = Number(value);
	}
	return state;
}

/** The adapters in words, for errors: name, description, flags and resolution. */
export function adaptersText(state: VirtualState): string {
	return state.adapters
		.map(
			(a) =>
				`${a.name} "${a.description}" flags 0x${a.flags.toString(16)}${a.size ? ` at ${sizeText(a.size)}` : ''}`
		)
		.join('; ');
}

/**
 * Why the virtual display is not the only display of the desktop and its primary; undefined when it
 * is. The hosted display left beside it would still take windows and stills, and films grab the
 * whole desktop.
 */
export function notSole(state: VirtualState): string | undefined {
	const virtual = state.adapters.find((a) => a.name === state.virtual);
	if (!virtual) return 'there is no virtual display';
	const others = state.adapters.filter((a) => a !== virtual && a.flags & ATTACHED);
	const problems = [
		...(virtual.flags & ATTACHED ? [] : ['the virtual display is not part of the desktop']),
		...(virtual.flags & PRIMARY ? [] : ['the virtual display is not the primary one']),
		...(others.length ? [`${others.map((a) => a.name).join(', ')} still part of the desktop`] : []),
		...(state.paths === 1 ? [] : [`${state.paths} active display paths`])
	];
	return problems.length ? problems.join(', ') : undefined;
}

/** Runs a virtual display script. */
export function readVirtual(step?: VirtualStep): VirtualState {
	const done = spawnSync(
		'powershell',
		['-NoProfile', '-NonInteractive', '-Command', virtualScript(step)],
		{ encoding: 'utf8' }
	);
	if (done.error) throw done.error;
	if (done.status !== 0)
		throw Error(
			`The virtual display script failed (${done.status}): ${(done.stderr || done.stdout).trim().slice(-800)}`
		);
	return parseVirtual(done.stdout);
}
