// What Windows itself puts over the browser on a hosted runner. A fresh Windows 11 asks for its
// privacy settings over the whole screen, and its firewall asks about each program that listens: on
// CI run 51976516744 both lay over Firefox from the first layer on, and 72 scenarios failed as if the
// app had drawn nothing. Provisioning keeps them away (`clearDesktop`), each start of the browser
// proves that its page is what the screen shows (`provenOnScreen`), and what lies over it is named.
// Only where the screen may be pictured (film.ts): on a person's computer nothing here lists a
// window, ends a program or changes a setting.
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { MARKERS } from '../../page/contract.ts';
import { firstLine } from '../../errors.ts';
import { findMarkers } from '../picture/markers.ts';
import { decode } from '../picture/picture.ts';
import { screenMayBeFilmed, type Region } from './film.ts';
import { ask, tell, type Args } from './powershell.ts';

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

/** At how many points along each side of the browser's window Windows is asked what is there. */
const POINTS = 15;

/** What scripts/windows.ps1 says of each window. */
export const Windows = z.array(
	z
		.object({ process: z.string(), pid: z.int(), kind: z.string(), title: z.string().transform((title) => title.replace(/[\r\n]/g, ' ').trim()), left: z.int(), top: z.int(), right: z.int(), bottom: z.int() })
		.transform(({ left, top, right, bottom, ...window }): DesktopWindow => ({ ...window, at: { x: left, y: top, width: right - left, height: bottom - top } }))
);

/** The place scripts/windows.ps1 is to look at, and at how many points. */
export const placeArgs = ({ x, y, width, height }: Region): Args => ({ Left: x, Top: y, Width: width, Height: height, Points: POINTS });

/** The windows a person sees on a place, by how much of it they take (scripts/windows.ps1, which refuses off a hosted runner). */
const windowsOn = (place: Region, limit: number) => ask('windows', Windows, limit, placeArgs(place));

/** Of the windows seen on the browser's place, those of other programs. */
export const lyingOver = (seen: DesktopWindow[], browser: string) =>
	seen.filter((w) => w.process.toLowerCase() !== browser && !SHELL.has(w.kind));

export const windowText = (w: DesktopWindow) =>
	`${w.process} "${w.title}" (${w.kind}, ${w.at.width}×${w.at.height} at ${w.at.x},${w.at.y})`;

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
	return lyingOver(await windowsOn(at, 30_000), browser).map(windowText);
}

/**
 * What a fresh Windows 11 puts over its desktop, by the program that shows it: the first-run page, the
 * Start menu, which opens by itself once that page is gone, the firewall's question, and the "System
 * Properties" the runner's image was left with. Only these, and WSL's question (`toEnd`), are ended
 * (Windows starts the Start menu again, closed): the runner itself has windows too.
 */
export const ENDED = ['WWAHost', 'StartMenuExperienceHost', 'PickerHost', 'SystemPropertiesPerformance'];

/** The windows of those listed whose programs `clearDesktop` ends. WSL's own is a terminal's or a plain console. */
export const toEnd = (windows: DesktopWindow[]) =>
	windows.filter((w) => ENDED.includes(w.process) || (['WindowsTerminal', 'wsl'].includes(w.process) && /\\wsl\.exe$/i.test(w.title)));

/** The runner's own console, which must live on: minimized, not ended. */
export const toMinimize = (windows: DesktopWindow[]) =>
	windows.filter((w) => w.process === 'hosted-compute-agent' && w.kind === 'ConsoleWindowClass');

/**
 * Clears a hosted Windows' desktop before the browser starts: the settings first, then what is already
 * open, looked for until two looks in a row find none (the Start menu comes a moment after the page).
 */
export async function clearDesktop(screen: Region, look = 3000): Promise<void> {
	if (!isHostedWindows()) throw Error("Windows' settings are changed only on a runner GitHub hosts");
	await tell('askNothing', 120_000);
	// Not a reason to stop: a window that comes all the same fails the proof (`provenOnScreen`), named.
	await ask('noWslWindow', z.boolean(), 60_000).then(
		(kept) => kept && console.log("WSL's window is kept from opening"),
		(error: unknown) => console.log(`::warning title=Windows::WSL's window could not be kept from opening: ${firstLine(error)}`)
	);
	// A look takes 20 s on the Arm runners. The image's "System Properties" shows only once the page and the Start menu
	// are gone: with 90 s for it all it was left, and lay over each browser started again (CI run 52878852159).
	const until = Date.now() + 5 * 60_000;
	for (let free = 0; free < 2 && Date.now() < until; ) {
		const seen = await windowsOn(screen, 60_000);
		const [over, own] = [toEnd(seen), toMinimize(seen)];
		if (over.length) {
			console.log(`Ended over the desktop: ${over.map(windowText).join('; ')}`);
			await tell('endPrograms', 60_000, { Pids: over.map((w) => w.pid).join(',') });
		}
		if (own.length) {
			console.log(`Minimized: ${own.map(windowText).join('; ')}`);
			await tell('minimizeWindows', 60_000, { Pids: own.map((w) => w.pid).join(',') });
		}
		free = over.length || own.length ? 0 : free + 1;
		if (free < 2) await delay(look);
	}
	const left = (await windowsOn(screen, 60_000)).filter((w) => !SHELL.has(w.kind));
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
			const seen = findMarkers(await decode(await screen.picture()));
			const seconds = ((Date.now() - began) / 1000).toFixed(1);
			if (seen.kind === 'found') return look === 1 ? undefined : `the page showed on the screen only after ${seconds} s`;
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
