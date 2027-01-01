// A student's steps (config/schema.ts's Step) carried out on a Device, visits, and the checks of what
// the page shows: the layout audit with its patience, and axe. The window sizes are in boxes.ts, the
// device's settings and the app's theme in settings.ts, the layers in layers.ts. Everything a person
// does goes through the device; the page is only read, except for what a scenario sets up and does
// not test (a link followed while the network is cut).
//
// Waits poll. A poll keeps going through a document that unloads or a call that fails for a moment
// (the next reading decides), but never through a dead browser, an abandoned lease or a skip.
import { setTimeout as delay } from 'node:timers/promises';
import { FIREFOX_WITHOUT_LESSONS } from '../config/matrix.ts';
import { landing, LANDS } from '../config/pages.ts';
import type { Step } from '../config/schema.ts';
import { Abandoned, NotPressable, Unsupported, describeControl, type Device, type Surroundings } from '../devices/device.ts';
import { TimedOut } from '../core/errors.ts';
import { firstLine, messageOf } from '../errors.ts';
import { fingerWasDown } from '../devices/clicked.ts';
import type { PageApi } from '../page/index.ts';
import type { Workers } from '../page/features.ts';
import { isNote, sentence, type AuditFinding } from '../page/findings.ts';
import type { SafariShift } from './safariShift.ts';
import type { Site } from '../site/contract.ts';
import type { TestContext } from 'node:test';
import { GivenUp, isDeath, maybeContext, noteInReport, Skip, skip } from './context.ts';

/** Said in the job's log as it happens, and in the scenario's report. */
function noted(line: string) {
	console.log(line);
	noteInReport(line);
}

/** Waits until the sheet over the map stands at the top: only there does its list scroll, to an end of its own. */
export const sheetUp = (d: Device) => until(() => d.call('sheetRaised', []), (up) => up, 'the sheet over the map to be raised', 10_000);

/** Errors no poll may wait through. */
export function fatal(error: unknown) {
	return (
		isDeath(error) ||
		error instanceof Abandoned ||
		error instanceof Skip ||
		error instanceof Unsupported ||
		error instanceof GivenUp
	);
}

/**
 * Reads until `ok` holds and returns that reading. Out of time it throws a `TimedOut`, which says what was
 * awaited and the last reading (or the last error).
 */
export async function until<T>(
	read: () => Promise<T>,
	ok: (value: T) => boolean,
	what: string,
	timeout = 20_000,
	every = 150
): Promise<T> {
	const end = Date.now() + timeout;
	let last: string | undefined;
	for (;;) {
		try {
			const value = await read();
			if (ok(value)) return value;
			last = typeof value === 'string' ? value : JSON.stringify(value);
		} catch (error) {
			if (fatal(error)) throw error;
			last = 'error: ' + firstLine(error);
		}
		if (Date.now() > end) {
			const says = `Timed out after ${Math.round(timeout / 1000)} s waiting for ${what}${last ? ` (last: ${last.slice(0, 400)})` : ''}`;
			throw new TimedOut(what, timeout, { says, last });
		}
		await delay(every);
	}
}

/**
 * Where the page stood when a wait on it ran out, for the failure's message: its address, the open layer
 * and how many are open, what has the focus, and the on-screen keyboard. So that one run tells a layer
 * that never opened from one that opened elsewhere, a field that lost the focus from a keyboard that never
 * came. A part that cannot be read says so; it never fails the step itself.
 */
export async function pageState(d: Device): Promise<string> {
	const read = async <T>(what: () => Promise<T>, text: (value: T) => string) =>
		what().then(text, (error: unknown) => `unread (${firstLine(error)})`);
	const parts = [
		`at ${await read(() => path(d), (at) => at)}`,
		`layer ${await read(
			async () => [await d.call('layer', [], { again: true }), await d.call('depth', [], { again: true })] as const,
			([kind, depth]) => `${kind ?? 'none'} (depth ${depth})`
		)}`,
		`focus on ${await read(() => d.call('focusState', [], { again: true }), (focus) => focus.active ?? 'nothing')}`,
		`keyboard ${d.keyboard ? await read(() => d.keyboard!.shown(), (up) => (up ? 'up' : 'down')) : 'none'}`
	];
	return ` [${parts.join('; ')}]`;
}

/**
 * The on-screen keyboard up for a field: pressed, if no keys show yet. An iPad may show it minimized to its
 * shortcut bar for every field until a person brings the keys back (iPadOS 18.6, 27 Dec 2026: the first field
 * of a session): so does this, as `fill` does, and says so. The time counts from the last press. No keys fail it.
 */
export async function keyboardUp(d: Device, field: string, timeout = 20_000) {
	const keyboard = d.keyboard!;
	if (await keyboard.shown()) return;
	await onceFree(() => d.press({ css: field }));
	const pressed = Date.now();
	let raised: string | undefined;
	const up = async () => {
		if (await keyboard.shown()) return true;
		if (Date.now() - pressed > 3000) raised = await keyboard.raise?.();
		return !!raised;
	};
	await untilSaying(d, up, (done) => done, 'the on-screen keyboard', timeout);
	if (raised) await untilSaying(d, () => keyboard.shown(), (shown) => shown, `the on-screen keyboard after ${raised}`, timeout);
	if (raised) console.log(`${d.info.device} showed its keyboard minimized to the shortcut bar: ${raised} brought the keys up`);
}

/** Puts the on-screen keyboard away where one is up; whether one was. */
export async function keyboardHidden(d: Device): Promise<boolean> {
	if (!d.keyboard || !(await d.keyboard.shown())) return false;
	await d.keyboard.hide();
	return true;
}

/** `until`, saying where the page stood (`pageState`) when it runs out. */
export async function untilSaying<T>(d: Device, read: () => Promise<T>, ok: (value: T) => boolean, what: string, timeout?: number): Promise<T> {
	return until(read, ok, what, timeout).catch(async (error: unknown) => {
		if (!(error instanceof TimedOut)) throw error;
		throw Error(error.message + (await pageState(d)), { cause: error });
	});
}

/** How long a layout may take to settle after a change: an emulator drawing in software takes long. */
function patience(d: Device) {
	return d.info.platform === 'desktop' ? 4000 : 12_000;
}

export const describeStep = (step: Step) =>
	[
		step.do,
		'css' in step ? step.css : 'path' in step ? step.path : 'key' in step ? step.key : 'to' in step ? step.to : '',
		'text' in step && step.text ? `"${step.text}"` : '',
		'value' in step ? step.value : ''
	]
		.filter(Boolean)
		.join(' ');

/** Waits until `seek` finds the control as a person would (visible, enabled, in reach). */
export async function sought(d: Device, what: { css: string; text?: string }, timeout = 20_000) {
	await until(
		() => d.call('seek', [what]),
		(state) => state === 'found',
		describeControl(what),
		timeout
	).catch(async (error: unknown) => {
		// Missing where the selector matches: what keeps each match from being found (its box, hidden…).
		if (!(error instanceof TimedOut) || error.last !== 'missing') throw error;
		const why = await d.call('unseen', [what], { again: true }).catch(() => '');
		throw why ? Error(`${error.message}: ${why}`, { cause: error }) : error;
	});
}

/**
 * Waits until `seek` finds the control and it has stopped moving (a page sliding in, a menu growing):
 * a person presses what holds still. Two readings of its box 150 ms apart must agree.
 */
export async function steady(d: Device, what: { css: string; text?: string }, timeout = 20_000) {
	let last = '';
	// The readings before the last, each once in a row, for the error of one that never held still.
	const seen: string[] = [];
	const note = (state: string) => {
		if (seen.at(-1) !== state) seen.push(state);
		if (seen.length > 6) seen.shift();
		return state;
	};
	const read = async () => {
		const state = await d.call('seek', [what]);
		if (state === 'missing') {
			const why = await d.call('unseen', [what]);
			return note(why ? `not pressable: ${why}` : 'not found');
		}
		if (state !== 'found') return note(state);
		const target = await d.call('target', []);
		const box = target ? [target.rect.x, target.rect.y, target.rect.width, target.rect.height].map(Math.round).join() : '';
		const still = box !== '' && box === last;
		const was = last;
		last = box;
		if (still) return 'still';
		return note(was ? `moving (${was} to ${box})` : `first reading (${box})`);
	};
	let readings = 0;
	let slowest = 0;
	await until(
		async () => {
			readings++;
			const started = Date.now();
			try {
				return await read();
			} catch (error) {
				if (!fatal(error)) note(`error: ${firstLine(error)}`);
				throw error;
			} finally {
				slowest = Math.max(slowest, Date.now() - started);
			}
		},
		(state) => state === 'still',
		`${describeControl(what)} to hold still`,
		timeout
	).catch(async (error: unknown) => {
		if (!(error instanceof TimedOut)) throw error;
		// One reading cannot tell a control that moves from one that stands still: what was slow is said.
		if (readings < 2)
			throw Error(
				`Timed out after ${Math.round(timeout / 1000)} s waiting for ${describeControl(what)} to hold still: ` +
					`the page took ${Math.round(slowest / 1000)} s to answer, too slow for a second reading (${seen.join(' | ') || 'no answer'})`
			);
		const before = seen.slice(0, -1);
		const took = `${readings} readings, the slowest in ${slowest} ms`;
		throw Error(`${error.message}; ${took}${before.length ? `, before the last: ${before.join(' | ')}` : ''}${await pageState(d)}`);
	});
}

/** The page's path (and query, which some steps' patterns name). */
export async function path(d: Device): Promise<string> {
	const url = new URL(await d.call('url', [], { again: true }));
	return url.pathname;
}

/**
 * How long a toast of the app's over a control is waited for: the longest the app shows one by itself
 * (ToastHost: 5 s, 8 s with an Undo button) and 2 s more.
 */
export const TOAST_WAIT = 10_000;

/**
 * A toast of the app's that keeps a finger from the control `steady` just marked (page/seek's
 * `toastOver`: not one over a corner, never the toast's own buttons): a person waits for it to go, as
 * it does by itself, and then presses. A person cannot press the control meanwhile either, so the wait
 * is no finding's end: the report's notes name the control, the toast and the page, each time. One
 * still over it after TOAST_WAIT stays (the app keeps some until they are closed: the re-sign-in
 * warning, a check-in's outcomes): the step fails on it, naming it.
 */
async function toastGone(d: Device, what: { css: string; text?: string }) {
	const over = await d.call('toastOver', [], { again: true });
	if (!over) return;
	const started = Date.now();
	await until(() => d.call('toastOver', [], { again: true }), (now) => !now, 'the toast to go', TOAST_WAIT).catch((error: unknown) => {
		if (fatal(error)) throw error;
		throw Error(`${describeControl(what)}: under a toast of the app's that stayed ${TOAST_WAIT / 1000} s: "${over}"`);
	});
	const note = `${describeControl(what)} was under a toast of the app's ("${over}") at ${await path(d)}: pressed once it had gone, ${Date.now() - started} ms later`;
	noted(note);
}

/**
 * Keeps one of the app's messages up until its own control is pressed: they go by themselves after 5 s,
 * and a slow machine takes longer to find the control and to press it. A step that presses in one checks
 * what the press does, not that time; the report's notes say each time that the message was held.
 */
async function toastHeld(d: Device, what: { css: string; text?: string }) {
	if (!what.css.includes('.toaster')) return;
	const held = await d.call('holdToast', [what.css], { again: true });
	if (held === null) return;
	const note = `The app's message "${held}" was held by the focus until ${describeControl(what)} was pressed: whether 5 s are enough to press it is not checked`;
	noted(note);
}

/**
 * The message a press is to bring, by the steps after it: the next one that is no wait for something to go, where
 * it sees one of the app's messages by its text.
 */
function messageAfter(steps: readonly Step[], press: number): { at: number; text: string } | undefined {
	const at = steps.findIndex((step, i) => i > press && step.do !== 'gone');
	const step = steps[at];
	return step?.do === 'see' && step.css.startsWith('.toaster ') && step.text !== undefined ? { at, text: step.text } : undefined;
}

/**
 * Lets the message go that was kept up from before its press (page/seek's `keepToast`), and says so in the report.
 * A slow Mac took 6 s after the press for the screenshot that ends it, and the message had gone by itself after its
 * 5 s, in full view on the film (iPadOS 18.6, CI run 52752408751).
 */
async function letGo(d: Device, stay: boolean) {
	const kept = await d.call('letToastGo', [stay], { again: true });
	if (!kept) return;
	const note = `The app's message "${kept.said}" was kept up by the focus from when it came until it was seen (${kept.ms} ms): whether 5 s are enough to read it is not checked`;
	noted(note);
}

/**
 * Does what needs a control in reach (a press, its place, a text for it) once the control is free: one the
 * page calls busy, a keyboard on its way out over it among them (page/seek.ts), is waited for as a person
 * waits, within the step's time. Whatever else is said of the control (disabled, missing, covered) fails at
 * once. For the texts of `runSteps` and for what a scenario asks of the device itself; a step's press has
 * its own wait (`pressSteadily`).
 */
export async function onceFree<T>(act: () => Promise<T>, timeout = 20_000): Promise<T> {
	const end = Date.now() + timeout;
	for (;;) {
		try {
			return await act();
		} catch (error) {
			if (fatal(error) || Date.now() > end || !(error instanceof NotPressable ? error.why === 'busy' : /: busy$/.test(messageOf(error)))) throw error;
		}
		await delay(150);
	}
}

/**
 * The control of a press with one to take `instead` (config/schema.ts): its own where a finger reaches it (enough of
 * it for a press, `inReach`), else the other, said in the report; where neither is in reach the step fails,
 * naming both. Its own waited for first, as every press waits for its control.
 */
export async function eitherInReach(
	d: Device,
	step: { css: string; text?: string; instead?: { css: string; text?: string }; timeout?: number }
): Promise<{ css: string; text?: string }> {
	const first = { css: step.css, text: step.text };
	if (!step.instead) return first;
	await steady(d, first, step.timeout);
	for (const what of [first, step.instead]) {
		if (!(await d.call('inReach', [what.css], { again: true }))) continue;
		const line = `Pressed ${describeControl(what)}${what === first ? '' : `, ${describeControl(first)} not being in reach`}`;
		noted(line);
		return what;
	}
	throw Error(`Neither ${describeControl(first)} nor ${describeControl(step.instead)} is in reach: something lies over each`);
}

/**
 * Why a press found no control to press that was there at the wait, no finger down yet: busy, disabled, missing, or
 * gone with its mark. The lesson's player takes its controls away while it starts a stream again that Firefox broke
 * off (Android 10, CI run 52878852159, "Nothing is marked"). Undefined where the press failed for anything else.
 */
function notNow(d: Device, error: unknown): NotPressable['why'] | undefined {
	if (error instanceof NotPressable) {
		// On phones a missing control fails at once where the page says what keeps it from a press, and on iOS always.
		const atOnce = d.info.platform === 'ios' || (d.info.platform === 'android' && error.unseen !== '');
		return error.why === 'missing' && atOnce ? undefined : error.why;
	}
	// By its words, until every device throws the class. The page's own sentence comes through a driver as text.
	const said = messageOf(error);
	if (/no longer marked|nothing is marked|before the press: it is gone/i.test(said)) return 'gone';
	return /: (busy|disabled|missing)$/.exec(said)?.[1] as NotPressable['why'] | undefined;
}

/**
 * Presses as a person does once the control holds still. A control that turns busy or disabled or goes, or a
 * view transition that starts, between the wait and the press is waited out again, within the step's
 * time; anything else the press throws fails the step, and so does whatever a second press of the device's own
 * throws: a finger was down before it. One that went is said in the report.
 */
async function pressSteadily(d: Device, what: { css: string; text?: string }, timeout = 20_000) {
	const end = Date.now() + timeout;
	await toastHeld(d, what);
	for (;;) {
		await steady(d, what, Math.max(1000, end - Date.now()));
		await toastGone(d, what);
		try {
			await d.press(what);
			return;
		} catch (error) {
			const why = notNow(d, error);
			if (fatal(error) || fingerWasDown(error) || Date.now() > end || !why) throw error;
			if (why === 'gone') {
				const line = `${describeControl(what)} went before it could be pressed: waited for again`;
				noted(line);
			}
		}
	}
}

/**
 * Follows the tab the last press opened (`page.opened`), or, with `here`, the page going to that
 * address itself (an in-app browser, where no second window opens): then `in place`, and the page is
 * where the steps go on. A device that cannot follow a tab, whose page stayed, is skipped here with
 * `Unsupported`. Otherwise one that finds no tab fails, saying what the page did instead: gone to an
 * address it was not to go to, the page waiting for what the tab hands back is lost. `pressedAt` is
 * where the page was before that press.
 */
/** A path pattern as it was written, for a message (`RegExp.source` escapes its slashes). */
const written = (pattern: RegExp) => pattern.source.replaceAll('\\/', '/');

async function openedTab(
	page: Device,
	pressedAt: string | undefined,
	here: RegExp | undefined
): Promise<{ tab: Device } | 'in place'> {
	const wentHere = async (wait: number) => {
		if (!here) return false;
		return until(() => path(page), (p) => here.test(p), `the page to go to ${written(here)}`, wait).then(
			() => true,
			(error: unknown) => {
				if (fatal(error)) throw error;
				return false;
			}
		);
	};
	// Already there: no window to look for (a device would wait its while for one).
	if (here && here.test(await path(page))) return 'in place';
	if (!page.opened) {
		if (await wentHere(5000)) return 'in place';
		throw new Unsupported(`${page.info.browser} on ${page.info.system} cannot follow a tab the page opens`);
	}
	try {
		return { tab: await page.opened(here) };
	} catch (error) {
		if (fatal(error)) throw error;
		if (await wentHere(5000)) return 'in place';
		const now = await path(page).catch(() => undefined);
		if (pressedAt !== undefined && now !== undefined && now !== pressedAt)
			throw Error(
				`No tab opened: the page itself went to ${now} (it was at ${pressedAt}), so the page that opened it is gone and nothing can hand it back what is done there (${messageOf(error)})`,
				{ cause: error }
			);
		throw Error(`${messageOf(error)}${here ? `, and the page did not go to ${written(here)} either` : ''}`, { cause: error });
	}
}

/**
 * Carries out a student's steps. Each failure names its step. A `tab` step moves the ones after it to
 * the tab the page opened, or back to the page's own; while they work in the tab, the run's evidence
 * pictures it (`Context.active`).
 */
export async function runSteps(page: Device, steps: readonly Step[]) {
	let d = page;
	const c = maybeContext();
	const active = c?.active;
	let pressedAt: string | undefined;
	/** Where the page went itself in place of opening a tab, until it comes back (`tab page`). */
	let away: { from: string; to: RegExp } | undefined;
	/** The step that sees a message kept up since the press before it. */
	let seesKept: number | undefined;
	for (const [i, step] of steps.entries()) {
		const what = describeStep(step);
		try {
			switch (step.do) {
				case 'press': {
					const next = steps[i + 1];
					pressedAt = next?.do === 'tab' && next.to === 'opened' ? await path(d) : undefined;
					if (next?.do === 'at' && next.passing) await d.call('addresses', ['keep']);
					const message = messageAfter(steps, i);
					if (message) {
						await d.call('keepToast', [message.text]);
						seesKept = message.at;
					}
					await pressSteadily(d, step.instead ? await eitherInReach(d, step) : { css: step.css, text: step.text }, step.timeout);
					break;
				}
				case 'fill': {
					await steady(d, { css: step.css }, step.timeout);
					await onceFree(() => d.fill({ css: step.css }, step.value), step.timeout);
					// What was typed must be what the field holds: a lost or doubled key is the device's fault.
					await until(
						() => d.call('written', [step.css], { again: true }),
						(value) => value === null || value === step.value,
						`the field to hold "${step.value}"`,
						5000
					);
					break;
				}
				case 'see':
					await sought(d, { css: step.css, text: step.text }, step.timeout);
					if (seesKept === i) {
						const next = steps[i + 1];
						await letGo(d, next?.do === 'press' && next.css.startsWith('.toaster '));
					}
					break;
				case 'gone':
					// In the page's own document, or in the frame the step names: a frame's match is not the page's.
					// Gone only when no match is shown: one disabled, or in a part of the page still busy, is
					// still there.
					await until(
						() => d.call('seek', [{ css: step.css, within: step.frame ?? 'page' }]),
						(s) => s === 'missing',
						`${step.css} to go`,
						step.timeout ?? 20_000
					);
					break;
				case 'at': {
					const pattern = new RegExp(step.path);
					const lacks = step.lacks === undefined ? undefined : new RegExp(step.lacks);
					if (step.passing) {
						if (steps[i - 1]?.do !== 'press') throw Error('Only a press before it says since when');
						await until(
							() => d.call('addresses', ['read'], { again: true }),
							(paths) => paths.some((p) => pattern.test(p)),
							`the page to stand at ${step.path} since the press`,
							step.timeout ?? 20_000
						);
						await d.call('addresses', ['drop']);
					} else if (!lacks) await until(() => path(d), (p) => pattern.test(p), `the address ${step.path}`, step.timeout ?? 20_000);
					else
						await until(
							async () => {
								const url = new URL(await d.call('url', [], { again: true }));
								return url.pathname + url.search + url.hash;
							},
							(address) => {
								const url = new URL(address, 'http://x');
								return pattern.test(url.pathname) && !lacks.test(url.search + url.hash);
							},
							`the address ${step.path} without ${step.lacks}`,
							step.timeout ?? 20_000
						);
					break;
				}
				case 'key':
					if (!d.key) skip(`${d.info.browser} on ${d.info.system} has no key to press (${step.key})`);
					await d.key(step.key);
					break;
				case 'back':
					await d.back();
					break;
				case 'forward':
					await d.forward();
					break;
				case 'reload':
					await d.reload();
					break;
				case 'tab':
					if (step.to === 'page') {
						d = page;
						// Signed in in place: the page must come back to where it was pressed, by itself.
						if (away) {
							const { from, to } = away;
							away = undefined;
							await until(
								() => path(page),
								(p) => p === from && !to.test(p),
								`the page to come back to ${from} from ${written(to)}`,
								step.timeout ?? 30_000
							);
						}
					} else {
						const here = step.here === undefined ? undefined : new RegExp(step.here);
						const followed = await openedTab(page, pressedAt, here);
						if (followed === 'in place') {
							if (pressedAt === undefined) throw Error('No press came before, to know where the page must come back to');
							away = { from: pressedAt, to: here! };
							d = page;
						} else d = followed.tab;
					}
					if (c) c.active = d === page ? active : d;
					break;
			}
		} catch (error) {
			if (fatal(error)) throw error;
			throw Error(`Step "${what}": ${messageOf(error)}`, { cause: error });
		}
	}
}

interface VisitOptions {
	build?: 'prod' | 'demo';
	/** The page may show an error or alert (a scenario that cuts the network expects one). */
	alerts?: boolean;
	/** How long the page may take to show its content. */
	timeout?: number;
	/** The app may send the student elsewhere (a career to pick first); the caller looks where. */
	redirect?: boolean;
	/**
	 * The page's lesson player need not have settled, and its failure notice is no error of the visit: the caller must
	 * then wait for the player's own controls, or for that notice, or a player that fails goes unseen. On a slow
	 * machine the notice is there before this looks (17.5-phone-1, CI run 53017330283).
	 */
	player?: false;
}

/**
 * The notice app.html shows a browser too old for the app (#unsupported) must never show where the
 * suite runs the app. It hides the rest of the page, but not from `shown` (the app starts beneath it
 * and its heading is there), so a visit looks for it where nothing else would catch it: on the demo
 * build `noAlerts` does, as the notice is an alert (both proved with the notice forced in Edge 159).
 */
export async function notTurnedAway(d: Device, route: string) {
	if ((await d.call('seek', [{ css: '#unsupported' }], { again: true })) !== 'missing')
		throw Error(
			`${route}: the "too old for MyBicocca" notice shows on ${d.info.browser} ${d.info.browserVersion}, which runs the app (app.html's first script)`
		);
}

/**
 * Opens a page as a student arriving at it, with nothing remembered from another scenario: the blank
 * page of the same build first, its storage forgotten, then the page, until it shows its content. A
 * redirect fails, but where the page goes on by design at its width (config/pages.ts' LANDS, which
 * `arrived` checks); so does an error or alert on a demo page (it has every answer it needs).
 */
export async function visit(d: Device, site: Site, route: string, options: VisitOptions = {}) {
	const build = options.build ?? 'demo';
	const blank = site.url(build, '__ci/blank');
	await (d.openUnmarked ? d.openUnmarked(blank) : d.open(blank));
	await d.call('forget', []);
	await d.open(site.url(build, route));
	await shown(d, route, options.timeout, options.player);
	const notice = options.player !== false && route.includes('/video/') ? await playerNotice(d, route) : options.player === false ? PLAYER_FAILED : undefined;
	if (!options.redirect) await arrived(d, site, route, { build });
	if (build === 'demo' && !options.alerts) await noAlerts(d, route, notice);
	else await notTurnedAway(d, route);
	// A field that takes the focus raises a phone's keyboard, or a tablet's shortcut bar alone; the page's own
	// layout is what is checked.
	if (d.keyboard && ((await d.keyboard.shown()) || (await d.keyboard.minimized?.()))) await d.keyboard.hide();
}

/**
 * Checks that the page is where it is to be at the viewport's width: at its own address (by path), or
 * where config/pages.ts' LANDS says it goes on to there (by path and query: the course still the one
 * open beside the list), unless it shows where LANDS says it stays (the Profile's pane). Where it must
 * go on, that is waited for; with `wait`, any right address is (the Profile beside the rail goes by
 * the calendar and comes back); otherwise anywhere else fails at once.
 */
export async function arrived(d: Device, site: Site, route: string, options: { build?: 'prod' | 'demo'; wait?: boolean; timeout?: number } = {}) {
	const own = new URL(site.url(options.build ?? 'demo', route)).pathname;
	const width = (await d.call('viewport', [], { again: true })).innerWidth;
	const needs = LANDS[route]?.needs;
	const supported = needs === undefined || (await d.call('supports', [needs], { again: true }));
	let { to, must } = landing(route, width, supported);
	// Shown where it stays (a course in the Profile's pane, kept open as the window widened), only
	// its own address is right.
	const stays = LANDS[route]?.stays;
	if (to && stays && (await d.call('seek', [{ css: stays }], { again: true })) === 'found') [to, must] = [undefined, false];
	const right = (at: string) => (must ? at === to : at === to || new URL(at, 'http://x').pathname === own);
	const at = await address(d);
	if (right(at)) return;
	const where = must ? `${to}, where it goes on to at ${width} px wide` : to ? `${own}, or ${to} where it goes on to at ${width} px wide` : own;
	if (!must && !options.wait) throw Error(`${route}: redirected to ${at}, not at ${where}`);
	await until(() => address(d), right, `${route} at ${where}`, options.timeout ?? 20_000);
}

/** The page's address: its path and query. */
async function address(d: Device): Promise<string> {
	const url = new URL(await d.call('url', [], { again: true }));
	return url.pathname + url.search;
}

/**
 * Why the browser runs no service worker for the app, or nothing where it runs one. iOS's WKWebView
 * runs them only for the domains an app declares its own (App-Bound Domains, `WKAppBoundDomains`,
 * iOS 14), which a web view showing whatever site, as an app's in-app browser does, cannot declare:
 * Apple's staff say there is no supported way otherwise (developer.apple.com/forums/thread/773539),
 * and WebKit's bug for service workers in any WKWebView is still open (bugs.webkit.org/show_bug.cgi?id=206741).
 * Apple's own documentation does not say it. The suite's test app declares none (apps/WKWebView), and
 * its pages' worker never said a word in CI run 51320866412, `getRegistrations` never answering.
 */
export function workerless(d: Device): string | undefined {
	if (d.info.platform === 'ios' && d.info.browser === 'wkwebview')
		return "WKWebView runs service workers only for an app's own App-Bound Domains, which an in-app browser has none of";
	return undefined;
}

/**
 * For a browser that runs none (`workerless`): no service worker controls the page for 10 s, and the
 * app's worker says nothing. One that does proves the rule wrong.
 */
export async function uncontrolled(d: Device, site: Site, why: string) {
	const said = site.listenToWorker();
	for (const end = Date.now() + 10_000; Date.now() < end; await delay(1000))
		if ((await d.call('controlled', [], { again: true })) || said().length)
			throw Error(`A service worker ran in ${d.info.browser}, which should run none (${why}): ${said().join(', ') || 'it controls the page'}`);
}

/** The registrations' workers as they are now, and all the page says of them in the words of a failure, or why it could not. */
export async function workersNow(d: Device): Promise<{ states: readonly Workers[]; told: string }> {
	const now = await d.call('workerState', [], { again: true }).catch((error: unknown) => messageOf(error));
	if (typeof now === 'string' || !now.states) return { states: [], told: JSON.stringify(now) };
	const words = (workers: Workers) => (['installing', 'waiting', 'active'] as const).map((which) => `${which}:${workers[which] ?? '-'}`).join(' ');
	return { states: now.states, told: JSON.stringify({ ...now, states: now.states.map(words) }) };
}

/** Waits until a service worker controls the page; says what became of it when none does. */
export async function controlled(d: Device, site: Site) {
	await until(() => d.call('controlled', [], { again: true }), (yes) => yes, 'the service worker to control the page', 90_000, 500).catch(
		async (error: unknown) => {
			throw Error(`${messageOf(error)}: ${(await workersNow(d)).told}; worker said ${site.worker.slice(-8).join(', ')}`);
		}
	);
}

/** The version of the app `build` serves now. */
export async function deployed(site: Site, build: 'prod' | 'demo') {
	const answer = await fetch(site.url(build, '_app/version.json'));
	return ((await answer.json()) as { version: string }).version;
}

/**
 * Waits until a service worker controls the page and keeps the whole of the version `build` serves now.
 * What the app promises offline holds from then on: the worker controls the page as soon as it has
 * what the app starts from, and fetches every other page's files after, once the app is idle.
 */
export async function keptOffline(d: Device, site: Site, build: 'prod' | 'demo') {
	await controlled(d, site);
	const version = await deployed(site, build);
	await until(() => d.call('keptOffline', [], { again: true }), (kept) => kept.includes(version), `the whole app (version ${version}) to be kept for offline use`, 120_000, 500).catch(
		async (error: unknown) => {
			throw Error(`${messageOf(error)}: ${(await workersNow(d)).told}; worker said ${site.worker.slice(-8).join(', ')}`);
		}
	);
}

/** The lesson player's failure notice. */
export const PLAYER_FAILED = '.stage > .overlay.error';

/**
 * Fails where a Firefox that cannot play the lessons, for `why`, would be skipped. It plays them on every desktop
 * here, on Linux through the system's FFmpeg: one that cannot was set up wrong (no FFmpeg, or one it does not
 * know), and its job would be green without a lesson seen. Not a release config/matrix.ts names on this system
 * (`without`), whose reason it gives, nor any other browser.
 */
export function firefoxPlays(d: Device, why: string, without = FIREFOX_WITHOUT_LESSONS): string | undefined {
	const { browser, browserVersion, platform, system } = d.info;
	if (browser !== 'firefox' || platform !== 'desktop') return undefined;
	// Ubuntu says its point release too: `Ubuntu 24.04.5 LTS`.
	const here = (named: string) => system === named || system.startsWith(named + '.') || system.startsWith(named + ' ');
	const known = without.find((one) => one.version === parseInt(browserVersion, 10) && here(one.system));
	if (known) return known.why;
	throw Error(`Firefox ${browserVersion} on ${system} must play the lessons, and config/matrix.ts names no reason why not: is its H.264 decoder there (on Linux the system's FFmpeg)? ${why}`);
}

/** Why this browser cannot play the lessons, or nothing. Opera for Linux has no H.264 decoder and says it plays it all the same. */
export async function cannotPlay(d: Device, without = FIREFOX_WITHOUT_LESSONS): Promise<string | undefined> {
	if (d.info.browser === 'opera' && d.info.platform === 'desktop') return 'Opera for Linux has no H.264 decoder (declared out of scope)';
	if (await d.call('playsVideo', [], { again: true })) return undefined;
	const why = 'This browser cannot play the lessons';
	return firefoxPlays(d, why, without) ?? why;
}

/**
 * Where the lesson player settled on its failure notice: right only in a browser that cannot play the
 * lessons, which the report says (the bar was not there to check), and the notice is then no error of the
 * page's (its selector, for `noAlerts`); in a browser that plays them it fails.
 */
export async function playerNotice(d: Device, route: string): Promise<string | undefined> {
	if (!(await d.call('exists', [PLAYER_FAILED], { again: true }))) return undefined;
	const why = await cannotPlay(d);
	if (!why) throw Error(`${route}: the lesson player shows its failure notice, though this browser plays the lessons`);
	noteInReport(`${route}: ${why}, so the lesson player shows its failure notice: its bar and controls were not there to be checked`);
	return PLAYER_FAILED;
}

/** Waits until the page shows its content (no skeletons, the map ready). */
export async function shown(d: Device, what: string, timeout = 45_000, player = true) {
	await until(() => d.call('pending', [player], { again: true, timeout: 15_000 }), (state) => state === true, what, timeout, 250);
}

/** Points a toolbar takes at the least: what an installed app's window must be shorter by than a tab's. */
const TOOLBAR = 30;

/**
 * What is wrong with a page as an installed app: it must know it is one (its display mode, or Safari's
 * `navigator.standalone`: a Home Screen page without a manifest keeps the display mode of a tab, iOS 26.0
 * and 26.5), and the browser's bars must be gone from around it, seen from outside the page: none of its
 * controls by name, or where the system names none, a toolbar's height less than `tab` had around it, a tab
 * of the same browser. A look that names nothing around the tab either would see no bar at all, and fails.
 */
export function unlikeAnApp(look: { standalone: boolean; homeScreen: boolean }, around?: Surroundings, tab?: Surroundings): string[] {
	const wrong: string[] = [];
	if (!look.standalone && !look.homeScreen) wrong.push('it is not standalone (neither its display-mode nor navigator.standalone says so)');
	if (!around) return wrong;
	if (around.controls) {
		if (around.controls.length) wrong.push(`the browser's controls are on the screen (${around.controls.join(', ')})`);
		if (!tab?.controls?.length) wrong.push('no control of the browser was found around a tab either, so the look at the screen says nothing');
	} else if (!tab || tab.height - around.height < TOOLBAR)
		wrong.push(`the browser's bars are on the screen (${Math.round(around.height)} high around it, ${tab ? Math.round(tab.height) : 'not known'} around a tab)`);
	return wrong;
}

/** Fails when the page shows an ErrorState or a `role=alert`. */
export async function noAlerts(d: Device, where: string, except?: string) {
	const { errors } = await d.call('states', except === undefined ? [] : [except], { again: true });
	if (errors.length) throw Error(`${where} shows an error: ${errors.join(' | ')}`);
}

/** The handle of a sheet that a finger on it would raise: the map's (`data-grip`), and the month's where it is one. */
const LOWERED_SHEET = '[data-grip] .handle[aria-expanded="false"], html:not([data-bars-unpinned]) [data-sheet-header] .handle[aria-expanded="false"]';

/**
 * Fails with every problem the layout audit finds in the page, the top layer or `scope`, once the
 * browser's folding bars are folded. A layout answers a change over several frames: only what is still
 * wrong after a while is wrong. `shift` keeps what may be Safari's own fault apart (suite/safariShift.ts).
 * The failure ends with what the screen showed of the page then, the visible part of the window: Safari can
 * leave it at the keyboard's height on later pages (402x216 of 402x651 on the iPhone of iOS 27.2).
 */
export async function audit(d: Device, where: string, scope?: string, shift?: Pick<SafariShift, 'keep'>) {
	// Folded before every audit, whether they did is not read here: not measured (on iOS two readings of
	// the whole screen, 2 s each on 15.5 and 7.9 s on 17.5, CI run 51320866412). Not under an open menu:
	// the swipe scrolls the list the menu was opened from, and the menu leaves the window with its button
	// (iPad 26.5, a calendar's menu, 26 Dec 2026). Nor over the map's or the month's lowered sheet: the finger
	// landed on it and raised it, as a student's does, and the looks at it opened were left out or came too late
	// (Firefox on Android 11 to 15, CI run 53105291489). What a finger moves there is the sheet, no page: no bar
	// folded by it. But in a window too low for the app's bars the month's stands in the page, which the finger scrolls.
	if (d.bars) {
		const over = await d.call('layer', [], { again: true });
		const onSheet = over === null && (await d.call('exists', [LOWERED_SHEET], { again: true }));
		if (over !== 'popover' && !onSheet) await d.bars.fold(false);
	}
	let found: AuditFinding[] = [];
	let problems: AuditFinding[] = [];
	const end = Date.now() + patience(d);
	for (;;) {
		// Its own reading of every control: 21 s on an iPhone and 63 s on an iPad for the deadlines of the huge
		// account, and 200 s on one with iPadOS 27.2, on Macs that took 15 to 60 s for a flick (CI run 53017330283).
		// Elsewhere a page that takes a minute stands still.
		found = await d.call('audit', shift ? [scope ?? null, true] : scope === undefined ? [] : [scope], { timeout: d.info.platform === 'ios' ? 240_000 : 60_000 });
		problems = found.filter((finding) => !isNote(finding));
		if (!problems.length || Date.now() > end) break;
		await delay(400);
	}
	for (const note of found.filter(isNote)) noteInReport(`${where}: ${sentence(note)}`);
	if (shift) problems = await shift.keep(where, problems);
	if (problems.length) throw Error(`${where}: ${problems.map(sentence).join(' | ')}${await visiblePart(d)}`);
}

/**
 * " [the visible part 402x216 of the window 402x651]": what the screen showed of the page, and ", the keyboard up"
 * where the device says a keyboard really is up (a field left in use, not Safari's fault); nothing where the page
 * does not say.
 */
async function visiblePart(d: Device) {
	const v = await d.call('viewport', [], { again: true }).catch(() => null);
	if (!v?.visual) return '';
	const r = Math.round;
	const up = (await d.keyboard?.shown().catch(() => false)) ? ', the keyboard up' : '';
	return ` [the visible part ${r(v.visual.width)}x${r(v.visual.height)} of the window ${r(v.innerWidth)}x${r(v.innerHeight)}${up}]`;
}

/** The control's state, once it stays right: what is still wrong after a while is wrong. */
type Inspected = ReturnType<PageApi['inspect']>;

export async function inspect(d: Device, selector?: string): Promise<Inspected> {
	let state: Inspected | undefined;
	let first: Inspected | undefined;
	const end = Date.now() + patience(d);
	for (;;) {
		state = await d.call('inspect', selector === undefined ? [] : [selector], { again: true });
		if (!state.violation) return state;
		first ??= state;
		if (Date.now() > end) break;
		await delay(120);
	}
	// The first wrong look too, where it differs from the last: what was moving and what stayed.
	const last = JSON.stringify(state);
	const before = JSON.stringify(first);
	throw Error(`${selector ?? 'the page'}: ${state.violation} (${last})${before !== last ? ` (at the first look: ${before})` : ''}`);
}

/** Waits until the visible area has kept still for a while (a turn, the keyboard, the bars). */
export async function settled(d: Device) {
	let last = '';
	let since = Date.now();
	await until(
		async () => {
			const v = await d.call('viewport', [], { again: true });
			const shape = [v.visual.offsetLeft, v.visual.offsetTop, v.visual.width, v.visual.height, v.visual.scale, v.innerWidth, v.innerHeight]
				.map(Math.round)
				.join();
			if (shape !== last) since = Date.now();
			last = shape;
			return Date.now() - since >= 900;
		},
		(still) => still,
		'a still viewport',
		30_000,
		200
	);
}

/**
 * Runs axe on the page (src/page/axe.ts: WCAG 2.0 to 2.2 at A and AA, target size). Returns the findings that fail: critical and
 * serious ones, except `aria-hidden-focus` where the browser has no `inert` (what it hides stays in the
 * keyboard's way: known, and minor). The others become the scenario's notes, as
 * does what was still moving when axe ran.
 */
export async function axeFailures(d: Device, t: TestContext, where: string): Promise<string[]> {
	const found = await d.call('axe', [], { timeout: 120_000 });
	const fails: string[] = [];
	// Measured mid-way: a colour may be one the page does not rest at.
	if (found.unsettled) t.diagnostic(`${where}: axe ran with the page ${found.unsettled}`);
	for (const issue of found.violations) {
		const line = `${where}: ${issue.rule} (${issue.impact ?? 'no impact'}) ${issue.nodes.map((n) => `${n.target} [${n.why}]`).join(', ')}`;
		const serious = issue.impact === 'critical' || issue.impact === 'serious';
		if (serious && !(issue.rule === 'aria-hidden-focus' && !found.inert)) fails.push(line);
		else t.diagnostic(line);
	}
	return fails;
}

