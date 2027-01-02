// Back, Forward and the reload as the browser's own buttons make them, and the page's focus given back after a reset.
import { setTimeout as delay } from 'node:timers/promises';
import { checkpoint } from '../../core/lease.ts';
import { untilSeen } from '../../core/wait.ts';
import { firstLine } from '../../errors.ts';
import type { DesktopName, Engine } from './capabilities.ts';
import { isDead } from './errors.ts';
import type { FirefoxHistory } from './firefoxHistory.ts';
import { safariHistory } from './safariDriver.ts';
import { DOCUMENT, RELOAD } from './scripts.ts';

type Session = WebdriverIO.Browser;

/** What they need of the window. */
interface MovedWindow {
	readonly target: { readonly browser: DesktopName };
	readonly engine: Engine;
	readonly handle: string;
	live(): Session;
	/** The session, with this window the current one. */
	on(): Promise<Session>;
	cdp<T = unknown>(command: string, params?: object): Promise<T>;
}

/**
 * Back or Forward as the browser's buttons do. Firefox's browsingContext.traverseHistory fails
 * with "History was not updated for index N" when the entry it went to did not stay (the page it
 * showed went on elsewhere at once): said with where the page is instead.
 */
export async function traverse(w: MovedWindow, s: Session, way: 'back' | 'forward', firefoxHistory: FirefoxHistory) {
	// safaridriver carries Back and Forward out without answering (safariDriver.ts).
	if (w.engine === 'safari') {
		const note = await safariHistory(s, way);
		if (note) console.log(note);
		return;
	}
	try {
		if (w.engine === 'firefox' && s.isBidi) await firefoxHistory.go(s, way, w.handle);
		else await (way === 'back' ? s.back() : s.forward());
	} catch (error) {
		if (isDead(error) || !/History was not updated for index/.test(String(error))) throw error;
		const at = await s.getUrl().then((url) => new URL(url), () => undefined);
		throw Error(`${way === 'back' ? 'Back' : 'Forward'} did not stay on the entry it went to: the page is at ${at ? at.pathname + at.search : 'an address it would not say'} (${firstLine(error)})`);
	}
}

/**
 * Reloads as the reload button does. Chromium's WebDriver refresh is that (CDP Page.reload,
 * through the service worker); geckodriver's skips the worker, so an offline reload would show
 * Firefox's error page instead of the worker's copy: there, and on Safari, the page reloads
 * itself, and the next document is waited for until it is interactive.
 */
export async function reload(w: MovedWindow) {
	const s = await w.on();
	if (w.engine === 'chromium') return void (await s.refresh());
	const left = (await s.executeScript(RELOAD, [])) as string;
	const look = async () => {
		checkpoint();
		await delay(100);
		const now = (await s.executeScript(DOCUMENT, []).catch((error: unknown) => {
			if (isDead(error)) throw error;
			return undefined;
		})) as [string, string] | undefined;
		return (now && now[0] !== left && now[1] !== 'loading') || undefined;
	};
	await untilSeen(look, { limit: 60_000, every: 0, late: () => Error('The page did not come back from its reload in 60 s') });
}

/**
 * Gives the page back the focus it had as the browser started, should it have none. A Tab that left
 * a dialog for the browser's own interface (a dialog failing the keyboard walk) leaves it there, and
 * WebDriver's keys, clicks and same-origin documents never bring it back; switching to the page's
 * window again does (measured on 24 Dec 2026 in Firefox, Edge and Chrome, headless). The reset's
 * blank page gave it back by itself in the same measurements: this is a check, and the switch is
 * logged when it is needed. Not an error when the page stays unfocused: Chrome 91 drawn under Xvfb,
 * with no window manager to give its window the focus, has none from its start (its very first
 * reset, before any scenario, logs it), and its keyboard checks pass all the same.
 * Chrome 160 and later no longer give it back on the switch: the page then has no focus on its next
 * document, and a field focused by script matches no :focus, though the page may say it has the focus
 * right after the switch. DevTools' bringToFront does, in Chrome 159, 160 and 161 alike (measured on
 * 29 Dec 2026 with each one's own driver): in Chromium it is asked after every switch, and said in the line.
 */
export async function regainFocus(w: MovedWindow): Promise<void> {
	const s = w.live();
	const focused = async () => (await s.executeScript('return document.hasFocus()', [])) === true;
	if (await focused()) return;
	await s.switchToWindow(w.handle);
	let after = await focused();
	let how = 'switched to its window again';
	if (w.engine === 'chromium') {
		await w.cdp('Page.bringToFront').catch(() => {});
		after = await focused();
		how += ' and brought it to the front by DevTools';
	}
	console.warn(`${w.target.browser}: the page had no focus after the reset; ${how}, ${after ? 'which gave it back' : 'and it still has none'}`);
}
