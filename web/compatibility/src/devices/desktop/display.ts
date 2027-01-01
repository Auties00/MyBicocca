// The screen a desktop browser needs, and a Windows runner's display: the modes its adapter offers,
// the one provisioning sets for the target's window and the viewports drawn in it, and the reading
// back. provision.ts sets it once per job (and processes.ts sizes Linux's virtual screen in the same
// way, with more room for the bars: linuxScreen); device.ts names what does not fit when a
// configuration's screen cannot hold it. The virtual display that takes the hosted one's place has
// its modes, settings and scaling steps here, and what its scripts say; virtualDisplay.ts installs and sets it.
import { z } from 'zod';
import { ask, type Args } from './powershell.ts';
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

const SizeSaid = z.object({ width: z.int(), height: z.int() });

/** What scripts/display.ps1 says. */
export const Display = z
	.object({
		/** Every size the display offers, the current one included. */
		offered: z.array(SizeSaid),
		/** Its resolution, after any change. */
		current: SizeSaid,
		/** What the taskbar leaves of it. */
		work: SizeSaid,
		/** ChangeDisplaySettingsEx's result, when a size was set. */
		set: z.int().optional()
	})
	.transform((said) => {
		const { offered, current } = said;
		const listed = offered.some((s) => s.width === current.width && s.height === current.height);
		return listed ? said : { ...said, offered: [...offered, current] };
	});
export type Display = z.infer<typeof Display>;

/** How long a script of the displays may take: compiling its C# takes the Arm runners most of half a minute. */
const SCRIPT_LIMIT = 300_000;

/** What a script is to change before it reads: a mode, or the scaling's step; nothing unless given. */
export type Change = { mode: Size } | { scale: number };
export const changeArgs = (change?: Change): Args => (!change ? {} : 'mode' in change ? { Width: change.mode.width, Height: change.mode.height } : { Step: change.scale });

/** Reads the primary display; given a size, sets it first (scripts/display.ps1). */
export const readDisplay = (size?: Size): Promise<Display> => ask('display', Display, SCRIPT_LIMIT, changeArgs(size && { mode: size }));

/** What the system keeps of the screen for the taskbar, in its pixels. */
export function reservedOf({ current, work }: Pick<Display, 'current' | 'work'>): Size {
	return {
		width: Math.max(0, current.width - work.width),
		height: Math.max(0, current.height - work.height)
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

let offered: string | undefined;

/** The modes this machine's display offers, in words, read once: for messages. */
export async function offeredModes(): Promise<string> {
	if (offered === undefined) {
		try {
			offered = sizesText((await readDisplay()).offered);
		} catch (error) {
			offered = `unknown (${(error as Error).message})`;
		}
	}
	return offered;
}

/** Absent, where a script says null of what there is not. */
const absent = <T extends z.ZodType>(shape: T) => shape.nullish().transform((value): z.output<T> | undefined => value ?? undefined);

/** What scripts/virtualDisplay.ps1 says. */
export const VirtualState = z.object({
	/** As EnumDisplayDevices tells them. */
	adapters: z.array(
		z.object({
			name: z.string(),
			description: z.string(),
			/** DISPLAY_DEVICE_ATTACHED_TO_DESKTOP 0x1, DISPLAY_DEVICE_PRIMARY_DEVICE 0x4, … */
			flags: z.int(),
			/** Its resolution; absent when it has none (not part of the desktop). */
			size: absent(SizeSaid)
		})
	),
	/** The virtual display's device name, once it exists. */
	virtual: absent(z.string()),
	/** The active display paths. */
	paths: z.int(),
	/** The virtual display's modes and resolution. */
	offered: z.array(SizeSaid).default([]),
	current: absent(SizeSaid),
	/** With one active display: its scaling. */
	scale: absent(z.object({ min: z.int(), current: z.int(), max: z.int() })),
	/** The primary monitor's effective DPI. */
	dpi: z.int(),
	work: SizeSaid,
	/** ChangeDisplaySettingsEx's result, when a mode was set. */
	set: z.int().optional(),
	/** DisplayConfigSetDeviceInfo's result, when a scaling was set. */
	scaled: z.int().optional()
});
export type VirtualState = z.infer<typeof VirtualState>;

const ATTACHED = 0x1;
const PRIMARY = 0x4;

/** Reads the displays; given a mode or a scaling's step, sets it on the virtual one first (scripts/virtualDisplay.ps1). */
export const readVirtual = (change?: Change): Promise<VirtualState> => ask('virtualDisplay', VirtualState, SCRIPT_LIMIT, changeArgs(change));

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
