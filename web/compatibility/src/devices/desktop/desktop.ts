// What Windows itself puts over the browser on a hosted runner. A fresh Windows 11 asks for its
// privacy settings over the whole screen, and its firewall asks about each program that listens: on
// CI run 51976516744 both lay over Firefox from the first layer on, and 72 scenarios failed as if the
// app had drawn nothing. Provisioning keeps them away (`clearDesktop`), each start of the browser
// proves that its page is what the screen shows (`provenOnScreen`), and what lies over it is named.
// Only where the screen may be pictured (film.ts): on a person's computer nothing here lists a
// window, ends a program or changes a setting.
import { execFile } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { MARKERS } from '../../page/contract.ts';
import { firstLine } from '../../errors.ts';
import { findMarkers } from '../native.ts';
import { screenMayBeFilmed, type Region } from './film.ts';
import { POWERSHELL_UTF8 } from './processes.ts';

/** A window that shows on the desktop. */
export interface DesktopWindow {
	process: string;
	pid: number;
	title: string;
	/** Its window class, as Windows calls it. */
	kind: string;
	/** Where it is, in the screen's pixels. */
	at: Region;
}

/** The desktop and its taskbar are windows too: nothing that comes over a page. */
const SHELL = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd']);

/** Whether this is a hosted Windows runner: the only desktop looked at, or changed. */
export const isHostedWindows = () => process.platform === 'win32' && screenMayBeFilmed();

/** Each script refuses by itself off a hosted runner, whoever starts it. */
const ONLY_HOSTED = `$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Only on a runner GitHub hosts' }
`;

/** At how many points along each side of the browser's window Windows is asked what is there. */
const POINTS = 15;

/**
 * Prints windows, one a line: `process|pid|class|left,top,right,bottom|title`. Given a place, those a
 * person sees there, by how much of it they take: Windows is asked at a grid of points, since its
 * list of windows (EnumWindows) leaves out its own full-screen pages and questions, the very ones that
 * lay over the browser (GitHub run 52013769575). Without a place, every window that shows, the
 * uppermost first, for the log: walked with FindWindowEx, less those Windows keeps but does not draw
 * (cloaked), the minimized and the empty.
 */
export function windowsScript(at?: Region): string {
	return `${windowsType()}
${at ? `[CiWindows]::At(${at.x}, ${at.y}, ${at.width}, ${at.height}, ${POINTS})` : '[CiWindows]::Shown()'}`;
}

function windowsType(): string {
	return `${ONLY_HOSTED}Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
public static class CiWindows {
	[StructLayout(LayoutKind.Sequential)]
	struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
	[StructLayout(LayoutKind.Sequential)]
	struct POINT { public int X; public int Y; }
	[DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT point);
	[DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, int which);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string kind, string title);
	[DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
	[DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
	[DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr window, int how);
	[DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out RECT rect);
	[DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr window, out int process);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int max);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int max);
	[DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
	[DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);
	// DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2: places in the screen's own pixels.
	static void Aware() { SetThreadDpiAwarenessContext(new IntPtr(-4)); }
	static string Text(IntPtr window) {
		RECT r;
		GetWindowRect(window, out r);
		int id;
		GetWindowThreadProcessId(window, out id);
		string name = "?";
		try { using (Process p = Process.GetProcessById(id)) name = p.ProcessName; } catch (Exception) { }
		StringBuilder title = new StringBuilder(200), kind = new StringBuilder(200);
		GetWindowText(window, title, 200);
		GetClassName(window, kind, 200);
		string said = title.ToString().Replace('\\r', ' ').Replace('\\n', ' ');
		return name + "|" + id + "|" + kind.ToString().Replace('|', ' ') + "|" + r.Left + "," + r.Top + "," + r.Right + "," + r.Bottom + "|" + said;
	}
	public static string[] At(int left, int top, int width, int height, int points) {
		Aware();
		Dictionary<IntPtr, int> seen = new Dictionary<IntPtr, int>();
		for (int i = 0; i < points; i++)
			for (int j = 0; j < points; j++) {
				POINT p;
				p.X = left + (int)((i + 0.5) * width / points);
				p.Y = top + (int)((j + 0.5) * height / points);
				IntPtr window = WindowFromPoint(p);
				if (window == IntPtr.Zero) continue;
				IntPtr root = GetAncestor(window, 2); // GA_ROOT
				if (root != IntPtr.Zero) window = root;
				int count;
				seen.TryGetValue(window, out count);
				seen[window] = count + 1;
			}
		List<IntPtr> order = new List<IntPtr>(seen.Keys);
		order.Sort(delegate(IntPtr a, IntPtr b) { return seen[b].CompareTo(seen[a]); });
		return order.ConvertAll<string>(Text).ToArray();
	}
	public static string[] Shown() {
		Aware();
		List<string> found = new List<string>();
		IntPtr window = IntPtr.Zero;
		for (int i = 0; i < 5000; i++) {
			window = FindWindowEx(IntPtr.Zero, window, null, null);
			if (window == IntPtr.Zero) break;
			int cloaked = 0;
			DwmGetWindowAttribute(window, 14, out cloaked, 4); // DWMWA_CLOAKED
			RECT r;
			if (!IsWindowVisible(window) || IsIconic(window) || cloaked != 0 || !GetWindowRect(window, out r)) continue;
			if (r.Right - r.Left >= 2 && r.Bottom - r.Top >= 2) found.Add(Text(window));
		}
		return found.ToArray();
	}
	public static void Minimize(int[] processes) {
		IntPtr window = IntPtr.Zero;
		for (int i = 0; i < 5000; i++) {
			window = FindWindowEx(IntPtr.Zero, window, null, null);
			if (window == IntPtr.Zero) break;
			int id;
			GetWindowThreadProcessId(window, out id);
			if (IsWindowVisible(window) && Array.IndexOf(processes, id) >= 0) ShowWindowAsync(window, 7); // SW_SHOWMINNOACTIVE
		}
	}
}
'@`;
}

/** What `windowsScript` printed. */
export function parseWindows(out: string): DesktopWindow[] {
	return out.split(/\r?\n/).flatMap((line) => {
		const m = line.match(/^([^|]*)\|(\d+)\|([^|]*)\|(-?\d+),(-?\d+),(-?\d+),(-?\d+)\|(.*)$/);
		if (!m) return [];
		const [left, top, right, bottom] = m.slice(4, 8).map(Number);
		return [{ process: m[1], pid: Number(m[2]), kind: m[3], at: { x: left, y: top, width: right - left, height: bottom - top }, title: m[8].trim() }];
	});
}

/** Of the windows seen on the browser's place, those of other programs. */
export const lyingOver = (seen: DesktopWindow[], browser: string) =>
	seen.filter((w) => w.process.toLowerCase() !== browser && !SHELL.has(w.kind));

export const windowText = (w: DesktopWindow) =>
	`${w.process} "${w.title}" (${w.kind}, ${w.at.width}×${w.at.height} at ${w.at.x},${w.at.y})`;

function powershell(script: string, ms: number): Promise<string> {
	return new Promise((done, fail) =>
		execFile(
			'powershell',
			['-NoProfile', '-NonInteractive', '-Command', POWERSHELL_UTF8 + script],
			{ encoding: 'utf8', timeout: ms },
			(error, stdout, stderr) => (error ? fail(Error(stderr.trim().slice(-800) || firstLine(error), { cause: error })) : done(stdout))
		)
	);
}

/**
 * What still lies over the browser at a second look, when the first found something: a notification of
 * Windows' own goes away by itself after some seconds.
 */
export async function staysOver(over: () => Promise<string[]>, wait = 15_000): Promise<string[]> {
	if (!(await over()).length) return [];
	await delay(wait);
	return over();
}

/** The windows of other programs over the browser's, as text; none anywhere but on a hosted Windows. */
export async function overBrowser(browser: string, at: Region): Promise<string[]> {
	if (!isHostedWindows()) return [];
	return lyingOver(parseWindows(await powershell(windowsScript(at), 30_000)), browser).map(windowText);
}

/**
 * What a fresh Windows 11 puts over its desktop, by the program that shows it: the first-run page, the
 * Start menu, which opens by itself once that page is gone, the firewall's question, and the "System
 * Properties" the runner's image was left with. Only these, and WSL's question (`toEnd`), are ended
 * (Windows starts the Start menu again, closed): the runner itself has windows too.
 */
export const ENDED = ['WWAHost', 'StartMenuExperienceHost', 'PickerHost', 'SystemPropertiesPerformance'];

/**
 * Keeps WSL's window from existing on the Windows 11 runners. Their `wsl.exe` is only the stub that offers
 * to install it, and GitHub's own agent calls it every 30 s: each call opened a window over the browser
 * (GitHub run 52021216215), and the installation it offers fails on the Arm runners (52027666313).
 * Windows starts, in its place, a program of its own that has no window and ends at once. Nothing on a
 * server, whose `wsl.exe` opens none, nor where WSL is installed.
 */
export const wslScript = () => `${ONLY_HOSTED}if ((Get-CimInstance Win32_OperatingSystem).ProductType -ne 1) { return }
if (Test-Path "$env:ProgramFiles\\WSL\\wsl.exe") { return }
$nothing = "$env:windir\\System32\\systray.exe"
if (-not (Test-Path $nothing)) { throw "$nothing is not there" }
$options = 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\wsl.exe'
New-Item -Path $options -Force | Out-Null
Set-ItemProperty -Path $options -Name Debugger -Value $nothing
"WSL's window is kept from opening"`;

/**
 * Keeps Windows from asking for its privacy settings (the policy DisablePrivacyExperience) and its
 * firewall from asking about programs that listen (NotifyOnListen: they stay blocked from outside,
 * unasked). Refuses anywhere but on a hosted runner by itself, whoever starts it: these are a
 * person's own settings.
 */
export const settingsScript = () => `${ONLY_HOSTED}$oobe = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\OOBE'
if (-not (Test-Path $oobe)) { New-Item -Path $oobe -Force | Out-Null }
Set-ItemProperty -Path $oobe -Name DisablePrivacyExperience -Value 1 -Type DWord
Set-NetFirewallProfile -All -NotifyOnListen False`;

/** Ends windows' programs, on a hosted runner only. */
export const endScript = (pids: number[]) =>
	`${ONLY_HOSTED}foreach ($id in ${pids.join(',')}) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }`;

/** The windows of those listed whose programs `clearDesktop` ends. WSL's own is a terminal's or a plain console. */
export const toEnd = (windows: DesktopWindow[]) =>
	windows.filter((w) => ENDED.includes(w.process) || (['WindowsTerminal', 'wsl'].includes(w.process) && /\\wsl\.exe$/i.test(w.title)));

/** The runner's own console, which must live on: minimized, not ended. */
export const toMinimize = (windows: DesktopWindow[]) =>
	windows.filter((w) => w.process === 'hosted-compute-agent' && w.kind === 'ConsoleWindowClass');

/** Minimizes the windows of these programs, on a hosted runner only. */
export const minimizeScript = (pids: number[]) => `${windowsType()}
[CiWindows]::Minimize(@(${pids.join(',')}))`;

/**
 * Clears a hosted Windows' desktop before the browser starts: the settings first, then what is already
 * open, looked for until two looks in a row find none (the Start menu comes a moment after the page).
 */
export async function clearDesktop(screen: Region, look = 3000): Promise<void> {
	if (!isHostedWindows()) throw Error("Windows' settings are changed only on a runner GitHub hosts");
	await powershell(settingsScript(), 120_000);
	// Not a reason to stop: a window that comes all the same fails the proof (`provenOnScreen`), named.
	const wsl = await powershell(wslScript(), 60_000).catch((error: unknown) => `::warning title=Windows::WSL's window could not be kept from opening: ${firstLine(error)}`);
	if (wsl.trim()) console.log(wsl.trim());
	// A look takes 20 s on the Arm runners. The image's "System Properties" shows only once the page and the Start menu
	// are gone: with 90 s for it all it was left, and lay over each browser started again (CI run 52878852159).
	const until = Date.now() + 5 * 60_000;
	for (let free = 0; free < 2 && Date.now() < until; ) {
		const seen = parseWindows(await powershell(windowsScript(screen), 60_000));
		const [over, own] = [toEnd(seen), toMinimize(seen)];
		if (over.length) {
			console.log(`Ended over the desktop: ${over.map(windowText).join('; ')}`);
			await powershell(endScript(over.map((w) => w.pid)), 60_000);
		}
		if (own.length) {
			console.log(`Minimized: ${own.map(windowText).join('; ')}`);
			await powershell(minimizeScript(own.map((w) => w.pid)), 60_000);
		}
		free = over.length || own.length ? 0 : free + 1;
		if (free < 2) await delay(look);
	}
	const left = parseWindows(await powershell(windowsScript(screen), 60_000)).filter((w) => !SHELL.has(w.kind));
	console.log(`On the desktop before the browser starts: ${left.map(windowText).join('; ') || 'no window'}`);
}

/** How long a page may take to show on the screen: a window of the system's may still be going away. */
const SHOWN_WITHIN_MS = 60_000;

/** The browser runs, and something else lies over it: its scenarios fail one by one, the job goes on. */
export class NotShown extends Error {
	override name = 'NotShown';
}

export interface OnScreen {
	/** Draws the markers in the middle of the page. */
	paint(): Promise<unknown>;
	erase(): Promise<unknown>;
	/** The browser's window as the screen shows it. */
	picture(): Promise<Buffer>;
	/** What lies over the browser's window. */
	over(): Promise<string[]>;
}

/**
 * Proves that the page is what the screen shows, before anything is tested on it: its markers are
 * looked for in a picture of the real screen, for up to `ms`. Returns how long that took when it was
 * not at once; throws, naming what lies over the browser, when they do not come.
 */
export async function provenOnScreen(screen: OnScreen, ms = SHOWN_WITHIN_MS): Promise<string | undefined> {
	const began = Date.now();
	await screen.paint();
	try {
		for (let look = 1; ; look++) {
			const seen = findMarkers(await screen.picture());
			const seconds = ((Date.now() - began) / 1000).toFixed(1);
			if ('found' in seen) return look === 1 ? undefined : `the page showed on the screen only after ${seconds} s`;
			if (Date.now() - began >= ms) {
				const over = await screen.over().catch((error: unknown) => [`the windows could not be listed: ${firstLine(error)}`]);
				throw new NotShown(
					`The screen does not show the browser's page (${JSON.stringify(seen)}, looked for ${seconds} s). Over it: ${over.join('; ') || 'no window of another program'}`
				);
			}
			await delay(Math.min(2000, ms));
		}
	} finally {
		await screen.erase().catch(() => {});
	}
}

const PROOF = 'data-ci-on-screen';

/** Draws three marker squares in the middle of whatever page is open, over everything on it, in their own colours under forced colours too. */
export const PAINT_PROOF = `var old = document.querySelector('[${PROOF}]');
if (old) old.remove();
var box = document.createElement('div');
box.setAttribute('${PROOF}', '');
box.style.cssText = 'all:initial;position:fixed;left:50%;top:50%;z-index:2147483647;pointer-events:none';
${JSON.stringify(MARKERS)}.forEach(function (colour) {
	var square = document.createElement('div');
	square.style.cssText = 'all:initial;forced-color-adjust:none;display:block;width:12px;height:12px;margin-bottom:12px;background:' + colour;
	box.appendChild(square);
});
document.documentElement.appendChild(box);`;
export const ERASE_PROOF = `var box = document.querySelector('[${PROOF}]');
if (box) box.remove();`;
