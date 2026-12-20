// What the suite's areas share: a student's steps (config/schema.ts's Step) carried out on a Device,
// visits, the layout audit with its patience, the window sizes desktops are given, and the dialog most
// scenarios open. Everything a person does goes through the device; the page is only read, except
// for what a scenario sets up and does not test (a link followed while the network is cut).
//
// Waits poll. A poll keeps going through a document that unloads or a call that fails for a moment
// (the next reading decides), but never through a dead browser, an abandoned lease or a skip.
import { setTimeout as delay } from 'node:timers/promises';
import { layers } from '../config/scenarios.ts';
import type { Layer, Step, Target } from '../config/schema.ts';
import { Unsupported, type Device, type Settings } from '../devices/device.ts';
import type { PageApi } from '../page/index.ts';
import type { Site } from '../site/contract.ts';
import type { TestContext } from 'node:test';
import { isDeath, maybeContext, skip, undo } from './context.ts';

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Errors no poll may wait through. */
export function fatal(error: unknown) {
	return isDeath(error) || (error instanceof Error && ['Abandoned', 'Skip', 'Unsupported', 'GivenUp'].includes(error.name));
}

/**
 * Reads until `ok` holds and returns that reading. On time out, the failure says what was awaited and
 * the last reading (or the last error).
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
			last = 'error: ' + message(error).split('\n')[0];
		}
		if (Date.now() > end) throw Error(`Timed out after ${Math.round(timeout / 1000)} s waiting for ${what}${last ? ` (last: ${last.slice(0, 400)})` : ''}`);
		await delay(every);
	}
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
		what.text ? `${what.css} "${what.text}"` : what.css,
		timeout
	);
}

/**
 * Waits until `seek` finds the control and it has stopped moving (a page sliding in, a menu growing):
 * a person presses what holds still. Two readings of its box 150 ms apart must agree.
 */
export async function steady(d: Device, what: { css: string; text?: string }, timeout = 20_000) {
	let last = '';
	await until(
		async () => {
			const state = await d.call('seek', [what]);
			if (state !== 'found') return state === 'missing' ? 'not found' : state;
			const target = await d.call('target', []);
			const box = target ? [target.rect.x, target.rect.y, target.rect.width, target.rect.height].map(Math.round).join() : '';
			const still = box !== '' && box === last;
			last = box;
			return still ? 'still' : `moving (${box})`;
		},
		(state) => state === 'still',
		what.text ? `${what.css} "${what.text}" to hold still` : `${what.css} to hold still`,
		timeout
	);
}

/** The page's path (and query, which some steps' patterns name). */
export async function path(d: Device): Promise<string> {
	const url = new URL(await d.call('url', [], { again: true }));
	return url.pathname;
}

/**
 * Presses as a person does once the control holds still. A control that turns busy or disabled, or a
 * view transition that starts, between the wait and the press is waited out again, within the step's
 * time; anything else the press throws fails the step.
 */
async function pressSteadily(d: Device, what: { css: string; text?: string }, timeout = 20_000) {
	const end = Date.now() + timeout;
	for (;;) {
		await steady(d, what, Math.max(1000, end - Date.now()));
		try {
			await d.press(what);
			return;
		} catch (error) {
			if (fatal(error) || Date.now() > end || !/: (busy|disabled|missing)$|no longer marked/.test(message(error))) throw error;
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
		return { tab: await page.opened() };
	} catch (error) {
		if (fatal(error)) throw error;
		if (await wentHere(5000)) return 'in place';
		const now = await path(page).catch(() => undefined);
		if (pressedAt !== undefined && now !== undefined && now !== pressedAt)
			throw Error(
				`No tab opened: the page itself went to ${now} (it was at ${pressedAt}), so the page that opened it is gone and nothing can hand it back what is done there (${message(error)})`,
				{ cause: error }
			);
		throw Error(`${message(error)}${here ? `, and the page did not go to ${written(here)} either` : ''}`, { cause: error });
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
	for (const [i, step] of steps.entries()) {
		const what = describeStep(step);
		try {
			switch (step.do) {
				case 'press': {
					const next = steps[i + 1];
					pressedAt = next?.do === 'tab' && next.to === 'opened' ? await path(d) : undefined;
					await pressSteadily(d, { css: step.css, text: step.text }, step.timeout);
					break;
				}
				case 'fill': {
					await steady(d, { css: step.css }, step.timeout);
					await d.fill({ css: step.css }, step.value);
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
					break;
				case 'gone':
					// In the page's own document, or in the frame the step names: a frame's match is not the page's.
					await until(
						() => d.call('seek', [{ css: step.css, within: step.frame ?? 'page' }]),
						(s) => s !== 'found',
						`${step.css} to go`,
						step.timeout ?? 20_000
					);
					break;
				case 'at': {
					const pattern = new RegExp(step.path);
					const lacks = step.lacks === undefined ? undefined : new RegExp(step.lacks);
					if (!lacks) await until(() => path(d), (p) => pattern.test(p), `the address ${step.path}`, step.timeout ?? 20_000);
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
			throw Error(`Step "${what}": ${message(error)}`, { cause: error });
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
}

/**
 * Opens a page as a student arriving at it, with nothing remembered from another scenario: the blank
 * page of the same build first, its storage forgotten, then the page, until it shows its content. A
 * redirect fails, and so does an error or alert on a demo page (it has every answer it needs).
 */
export async function visit(d: Device, site: Site, route: string, options: VisitOptions = {}) {
	const build = options.build ?? 'demo';
	await d.open(site.url(build, '__ci/blank'));
	await d.call('forget', []);
	await d.open(site.url(build, route));
	await shown(d, route, options.timeout);
	const wanted = new URL(site.url(build, route)).pathname;
	const at = await path(d);
	if (!options.redirect && at !== wanted && !(route === 'settings' && at === '/settings/appearance')) throw Error(`${route}: redirected to ${at}`);
	if (build === 'demo' && !options.alerts) await noAlerts(d, route);
	// A field that takes the focus raises a phone's keyboard; the page's own layout is what is checked.
	if (d.keyboard && (await d.keyboard.shown())) await d.keyboard.hide();
}

/** Waits until the page shows its content (no skeletons, the map ready). */
export async function shown(d: Device, what: string, timeout = 45_000) {
	await until(() => d.call('pending', [], { again: true, timeout: 15_000 }), (state) => state === true, what, timeout, 250);
}

/** Fails when the page shows an ErrorState or a `role=alert`. */
async function noAlerts(d: Device, where: string) {
	const { errors } = await d.call('states', [], { again: true });
	if (errors.length) throw Error(`${where} shows an error: ${errors.join(' | ')}`);
}

/**
 * Fails with every problem the layout audit finds in the page, the top layer or `scope`, once the
 * browser's folding bars are folded. A layout answers a change over several frames: only what is still
 * wrong after a while is wrong.
 */
export async function audit(d: Device, where: string, scope?: string) {
	if (d.bars) await d.bars.fold();
	let problems: string[] = [];
	const end = Date.now() + patience(d);
	for (;;) {
		problems = await d.call('audit', scope === undefined ? [] : [scope], { timeout: 60_000 });
		if (!problems.length) return;
		if (Date.now() > end) break;
		await delay(400);
	}
	throw Error(`${where}: ${problems.join(' | ')}`);
}

/** The control's state, once it stays right: what is still wrong after a while is wrong. */
type Inspected = ReturnType<PageApi['inspect']>;

export async function inspect(d: Device, selector?: string): Promise<Inspected> {
	let state: Inspected | undefined;
	const end = Date.now() + patience(d);
	for (;;) {
		state = await d.call('inspect', selector === undefined ? [] : [selector], { again: true });
		if (!state.violation) return state;
		if (Date.now() > end) break;
		await delay(120);
	}
	throw Error(`${selector ?? 'the page'}: ${state.violation} (${JSON.stringify(state)})`);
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

// ---- Desktop window sizes -------------------------------------------------------------------------

export type Box = readonly [width: number, height: number];
export const PHONE: Box = [390, 844];
export const LANDSCAPE: Box = [844, 390];
const TABLET: Box = [820, 1180];
/** A tablet as a real window can show it: a screen is rarely 1180 tall. */
export const SHORT_TABLET: Box = [820, 900];
export const DESKTOP: Box = [1280, 800];

/** Whether a box fits what the device's windows can be. */
export function fits(d: Device, box: Box) {
	return !!d.window && box[0] >= d.window.min.width && box[1] >= d.window.min.height;
}

/**
 * The window sizes a desktop gives every page: a phone, both ways, a tablet and a desktop where sizes
 * are emulated; the tablet and desktop where they are real windows (Safari). Phones and tablets have
 * their screen configuration: one `undefined`, as they are.
 */
export function boxes(d: Device): (Box | undefined)[] {
	if (!d.window || d.info.platform !== 'desktop') return [undefined];
	const all = d.window.emulated ? [PHONE, LANDSCAPE, TABLET, DESKTOP] : [SHORT_TABLET, DESKTOP];
	const fit = all.filter((box) => fits(d, box));
	return fit.length ? fit : [undefined];
}

export const named = (box: Box | undefined) => (box ? `${box[0]}x${box[1]}` : 'its screen');

/** Gives the page's viewport a size and waits until the page lays out at it. */
export async function resize(d: Device, box: Box, devicePixelRatio?: number) {
	if (!d.window) skip(`${d.info.browser} on ${d.info.system} has no window to size`);
	await d.window.resize(box[0], box[1], devicePixelRatio);
	if (!d.window.emulated) return;
	await until(() => d.call('viewport', [], { again: true }), (v) => v.innerWidth === box[0], `the page to be ${box[0]} wide`, 10_000);
}

// ---- Settings ----------------------------------------------------------------------------------------

/**
 * Applies settings. A device with no settings at all skips; one that cannot be set to a value throws
 * `Unsupported`, which `scenario()` turns into a skip with its reason.
 */
export async function apply(d: Device, settings: Partial<Settings>) {
	if (!d.apply) skip(`${d.info.browser} on ${d.info.system} cannot be set to ${Object.keys(settings).join(', ')}`);
	await d.apply(settings);
}

/** Where the app keeps its theme; the one preference `forget()` keeps. */
const THEME_KEY = 'mybicocca:theme';
/** The app's own default (lib/ui/theme.svelte.ts): the system's scheme, the university's palette. */
const DEFAULT_THEME = JSON.stringify({ mode: 'system', palette: 'bicocca' });

/**
 * Puts the app's theme back to its default on both builds when the scenario ends: for scenarios that
 * store one, or whose steps choose one in the app. No reset does it (forget() keeps the theme), so
 * without this a dark theme would leak into every later area.
 */
export function restoreThemeAfter() {
	undo(async (d, site) => {
		for (const build of ['demo', 'prod'] as const) {
			await d.open(site.url(build, '__ci/blank'));
			await d.call('store', [THEME_KEY, DEFAULT_THEME]);
		}
		await d.open(site.url('demo', '__ci/blank'));
	});
}

/** Stores the app's theme on a build, as the student's choice, until the scenario ends. */
export async function storeTheme(d: Device, site: Site, mode: 'light' | 'dark', build: 'demo' | 'prod' = 'demo') {
	restoreThemeAfter();
	await d.open(site.url(build, '__ci/blank'));
	if (!(await d.call('store', [THEME_KEY, JSON.stringify({ mode, palette: 'bicocca' })]))) throw Error('The theme could not be stored: storage is blocked');
}

/** Whether a flow's steps choose a theme in the app. */
export const choosesTheme = (steps: readonly Step[]) => steps.some((s) => 'css' in s && /theme/.test(s.css));

// ---- axe ----------------------------------------------------------------------------------------------

/**
 * Runs axe on the page (src/page/axe.ts: WCAG 2.0 to 2.2 at A and AA, target size; low contrast the
 * design chose, in the stored list, comes back as listed). Returns the findings that fail: critical and
 * serious ones, except `aria-hidden-focus` where the browser has no `inert` (what it hides stays in the
 * keyboard's way: known, and minor). The others, and the listed ones, become the scenario's notes.
 */
export async function axeFailures(d: Device, t: TestContext, where: string): Promise<string[]> {
	const found = await d.call('axe', [], { timeout: 120_000 });
	const fails: string[] = [];
	for (const issue of found.violations) {
		const line = `${where}: ${issue.rule} (${issue.impact ?? 'no impact'}) ${issue.nodes.map((n) => n.target).join(', ')}`;
		const serious = issue.impact === 'critical' || issue.impact === 'serious';
		if (serious && !(issue.rule === 'aria-hidden-focus' && !found.inert)) fails.push(line);
		else t.diagnostic(line);
	}
	for (const issue of found.listed) t.diagnostic(`${where}: listed ${issue.rule} ${issue.nodes.map((n) => n.target).join(', ')}`);
	return fails;
}

// ---- The dialog most scenarios open -----------------------------------------------------------------

export const DIALOG = 'dialog[open]';
export const PIN = {
	dialog: DIALOG,
	field: DIALOG + ' input[data-autofocus]',
	submit: DIALOG + ' footer button[type="submit"]',
	cancel: DIALOG + ' footer button:first-child',
	invalid: DIALOG + ' input[aria-invalid="true"]'
} as const;

export function layerNamed(name: string): Layer {
	const layer = layers.find((l) => l.name === name);
	if (!layer) throw Error(`No layer is named ${name}`);
	return layer;
}

/** Opens the PIN dialog of the security settings, as a student does, and waits until it is in place. */
export async function openPin(d: Device, site: Site) {
	await visit(d, site, 'settings/security');
	await runSteps(d, layerNamed('pin-create').open);
	await until(() => d.call('exists', [PIN.field], { again: true }), (e) => e, 'the PIN dialog');
	await settled(d);
}

/** Opens a layer as `layers` describes it, filled in if it says so; the keyboard put away after. */
export async function openLayer(d: Device, site: Site, layer: Layer) {
	await visit(d, site, layer.route);
	await runSteps(d, layer.open);
	await until(() => d.call('layer', [], { again: true }), (kind) => kind !== null, `the layer ${layer.name} to open`);
	if (layer.fill) await runSteps(d, [layer.fill]);
	if (d.keyboard && (await d.keyboard.shown())) await d.keyboard.hide();
	await settled(d);
}

/** Why the browser cannot open a layer at all, or nothing. */
export async function cannotOpen(d: Device, layer: Layer): Promise<string | undefined> {
	if (layer.needs === 'video') {
		// Opera for Linux ships without an H.264 decoder and says it plays it all the same.
		if (d.info.browser === 'opera' && d.info.platform === 'desktop') return 'Opera for Linux has no H.264 decoder (declared out of scope)';
		if (!(await d.call('playsVideo', [], { again: true }))) return 'This browser cannot play the lessons';
	}
	if (layer.needs === 'camera' && !(await d.call('hasCamera', [], { again: true }))) return 'There is no camera here';
	return undefined;
}

/**
 * Whether a layer is for a configuration's layout: `wide` only where the app shows its desktop layout
 * (a desktop window), `phone` only on the phone layout (a phone, or a desktop at a phone's size).
 */
export function layerFits(layer: Layer, target: Target, box: Box | undefined): boolean {
	if (box) return !((layer.wide && box !== DESKTOP) || (layer.phone && box !== PHONE));
	if (layer.wide) return false;
	return !(layer.phone && (target.kind === 'ios' || target.kind === 'android') && target.family !== 'phone');
}

/** Closes the top layer as the device's user would: Escape on a keyboard, its close button by touch. */
export async function closeLayer(d: Device, layer: Layer) {
	const open = await d.call('depth', [], { again: true });
	if (d.key && !d.info.touch) {
		await d.key('Escape');
		// The first one empties a search box.
		if (layer.fill) await d.key('Escape');
	} else {
		const closer = await d.call('closer', []);
		if (!closer) return 'it has no close button to press';
		await d.press({ css: closer });
	}
	await until(() => d.call('depth', [], { again: true }), (depth) => depth < open, `${layer.name} to close`, 8000);
	return undefined;
}

/** The route's picture name: `grades-1280x800.png` (publish compares them by this name). */
export const pictureName = (route: string, size: Box) => route.replace(/[^\w.-]+/g, '_') + '-' + size.join('x') + '.png';


/**
 * The PIN dialog as a student uses it on a phone: its buttons clear of the browser's bars (and, with
 * `keyboard`, of the on-screen keyboard over the field), the empty PIN refused, the page back to its
 * height once the keyboard goes, and Cancel closing it. With `keyboard` the phone is turned while the
 * dialog is open, before Cancel.
 */
export async function useTheDialog(d: Device, site: Site, options: { keyboard?: boolean } = {}) {
	await openPin(d, site);
	await inspect(d);
	if (options.keyboard) {
		if (!d.keyboard) skip(`${d.info.browser} on ${d.info.system} has no on-screen keyboard`);
		if (!(await d.keyboard.shown())) await d.press({ css: PIN.field });
		await until(() => d.keyboard!.shown(), (up) => up, 'the on-screen keyboard', 20_000);
		await settled(d);
		await inspect(d, PIN.field);
	} else if (d.keyboard && (await d.keyboard.shown())) {
		await d.keyboard.hide();
		await settled(d);
	}
	await inspect(d, PIN.cancel);
	await inspect(d, PIN.submit);
	if (await d.call('exists', [PIN.invalid])) throw Error('The empty PIN is refused before it is sent');
	await d.press({ css: PIN.submit });
	await until(() => d.call('exists', [PIN.invalid], { again: true }), (e) => e, 'the empty PIN to be refused');
	if (d.keyboard && (await d.keyboard.shown())) await d.keyboard.hide();
	await settled(d);
	const after = await inspect(d);
	// A keyboard that left its gap behind shows as a page shorter than before it opened. Firefox enlarges
	// a small field and leaves the page so: compare at the zoom the page is at.
	const whole = after.layoutHeight * Math.min(1, after.width / after.layoutWidth);
	if (options.keyboard && after.height < whole - 60) throw Error(`The page stayed ${after.height}px high after the keyboard closed`);
	if (options.keyboard && d.orientation) {
		await d.orientation.set((await d.orientation.get()) === 'portrait' ? 'landscape' : 'portrait');
		await settled(d);
	}
	await d.press({ css: PIN.cancel });
	await until(() => d.call('exists', [PIN.dialog], { again: true }), (e) => !e, 'Cancel to close the dialog');
	await inspect(d);
}

/** The most layout shift a page may have. */
const MOST_SHIFT = 0.1;

/**
 * Fails when the page's layout shifted more than MOST_SHIFT since `since` (ms since the document
 * started; 0: its whole life) or since the last `layoutShiftReset`; skips where the browser reports no
 * layout shifts. Waits a moment first: late fonts and pictures move things after the content shows.
 */
export async function layoutShift(d: Device, where: string, since?: number) {
	await delay(1500);
	const options = since === undefined ? {} : { since };
	// The first call starts the measure; web-vitals reports once it has seen the first paint.
	const shift = await until(
		() => d.call('layoutShift', [options]),
		(s) => !s.supported || s.measured,
		`${where}: web-vitals to measure the layout shifts`,
		10_000,
		250
	);
	if (!shift.supported) skip(`${d.info.browser} ${d.info.browserVersion} reports no layout shifts`);
	if (shift.value > MOST_SHIFT)
		throw Error(
			`${where}: layout shift ${shift.value.toFixed(3)} > ${MOST_SHIFT} (${shift.shifts} shifts, most by ${shift.largest ?? 'an unnamed element'} at ${shift.at} ms)`
		);
	return shift.value;
}
