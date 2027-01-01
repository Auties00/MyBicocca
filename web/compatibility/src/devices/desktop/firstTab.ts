// The tab a browser's page takes as the browser starts: one in a window's tab strip, on a blank page, before the driver is
// asked anything about it (device.ts).
import { setTimeout as delay } from 'node:timers/promises';
import { firstLine } from '../../errors.ts';
import type { DesktopName, Engine } from './capabilities.ts';
import { askWindows, CdpTarget, debuggerAddress, targetIdOf } from './cdp.ts';
import { tabAtStart, type StartWindow, type TabStrips } from './windows.ts';

type Session = WebdriverIO.Browser;

/** What the start needs of the browser's own window. */
interface StartedWindow {
	readonly target: { readonly browser: DesktopName };
	readonly engine: Engine;
	/** Whether the browser was started for an installed app alone, in a window with no tab strip. */
	readonly isApp: boolean;
	/** The window the page is in: another, where Opera gives it a tab of its own. */
	handle: string;
	/** Makes a window the session's current one. */
	select(handle: string): Promise<void>;
}

/**
 * The window the page takes at start (tabAtStart): in a Chromium, one in a window's tab strip,
 * made the session's current one where the driver's first window is in none.
 */
export async function firstTab(w: StartedWindow, s: Session, tabStrips: TabStrips): Promise<string> {
	const first = await s.getWindowHandle();
	if (w.engine !== 'chromium' || w.isApp) return first;
	const address = debuggerAddress(s, w.target.browser);
	let shown: StartWindow[] = [];
	const look = async () => {
		const handles = await s.getWindowHandles();
		const targets = (await CdpTarget.targets(address)).filter((t) => handles.some((h) => targetIdOf(h) === t.id));
		const inOne = await tabStrips.inOne(targets, askWindows(address));
		return (shown = handles.map((handle) => {
			const id = targetIdOf(handle);
			return { handle, url: targets.find((t) => t.id === id)?.url ?? '', inStrip: inOne.has(id) };
		}));
	};
	const tab = await tabAtStart(first, look);
	if (tab === first) return first;
	await s.switchToWindow(tab);
	const at = (handle: string) => shown.find((w) => w.handle === handle)?.url || '(no address yet)';
	console.log(`${w.target.browser}'s driver started on ${at(first)}, in no tab strip: the page takes the tab on ${at(tab)}`);
	return tab;
}

/**
 * Chromium browsers start on a page of their own, which can be a remote one: Edge's new tab page
 * from ntp.msn.com, heavy, and loading itself again as it signs in. chromedriver holds a tab's
 * commands until that tab's renderer answers, and on a busy runner Edge's did not in 60 s (CI runs
 * 50945138036 and 51060324812: "Timed out receiving message from renderer: 60.000" on the start's
 * first script; locally, a start tab whose script never yields holds the first script for good).
 * So, before the driver is asked anything about it, the first tab is put on about:blank through
 * our own DevTools connection, which navigates from the browser's side: the renderer of the page
 * it leaves need not answer (locally, from a script that never yields, in 1.5 s). The tab stays
 * the browser's own: Opera does not close its start tab, and Vivaldi's tab strip takes no tab
 * opened from outside it. A browser that goes on to its start page by itself a moment later is
 * put back. What the tab showed is said in the log, and a tab that cannot be moved is left where
 * it is, as before, saying why.
 */
export async function blankTab(w: StartedWindow, s: Session) {
	if (w.target.browser === 'opera') return ownTab(w, s);
	const address = debuggerAddress(s, w.target.browser);
	const id = targetIdOf(w.handle);
	const urlOf = async () => (await CdpTarget.targets(address)).find((t) => t.id === id)?.url;
	const shown = new Set<string>();
	const tab = await CdpTarget.connect(address, w.handle);
	try {
		for (let round = 0; round < 3; round++) {
			const url = await urlOf();
			if (url === undefined) throw Error(`The browser's first tab ${id} is gone`);
			if (url !== 'about:blank') {
				shown.add(url || '(no address yet)');
				await tab.send('Page.navigate', { url: 'about:blank' }, 15_000);
			}
			// On about:blank, and still there a moment later.
			let at: string | undefined;
			for (const until = Date.now() + 10_000; Date.now() < until; await delay(100))
				if ((at = await urlOf()) === 'about:blank') break;
			if (at !== 'about:blank') throw Error(`The browser's first tab did not go to about:blank: it is at ${at}`);
			await delay(1000);
			if ((await urlOf()) === 'about:blank') break;
		}
	} catch (error) {
		// Left as the browser opened it, as before: the start goes on, and says why.
		console.warn(`${w.target.browser} left on its start page ${[...shown].join(', ')}: ${firstLine(error)}`);
		return;
	} finally {
		tab.close();
	}
	console.log(
		`${w.target.browser} started on ${shown.size ? [...shown].join(', then ') + ', put on about:blank' : 'about:blank'}`
	);
}

/**
 * Opera starts on its Speed Dial, and that tab's own contents, moved to a page from outside (by
 * DevTools or the driver), take the browser down (SIGTRAP) once the page opens a tab: the flows'
 * E-Learning sign-in, Opera 142 on CI and locally, also with DevTools alone. A person never moves
 * them: an address typed there loads in Opera's preloaded start page instead, whose tab opens
 * tabs as any (xdotool, Opera 142). So the page gets a tab of its own, as a person's next one,
 * and the Speed Dial tab is closed; its contents stay loaded out of sight (device.ts `surfaces`).
 */
async function ownTab(w: StartedWindow, s: Session) {
	const address = debuggerAddress(s, w.target.browser);
	const start = targetIdOf(w.handle);
	const first = await CdpTarget.connect(address, w.handle);
	let made: string;
	try {
		({ targetId: made } = await first.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' }, 15_000));
	} finally {
		first.close();
	}
	const own = await CdpTarget.connect(address, made);
	try {
		await own.send('Target.closeTarget', { targetId: start }, 15_000);
	} finally {
		own.close();
	}
	const handle = (await s.getWindowHandles()).find((h) => targetIdOf(h) === made);
	if (!handle) throw Error(`Opera's new tab ${made} is not among the driver's windows`);
	w.handle = handle;
	await w.select(handle);
	console.log('opera started on its Speed Dial: the page has a tab of its own, the Speed Dial tab closed');
}
