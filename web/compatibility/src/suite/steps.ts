// A student's steps (config/schema.ts's Step) carried out on a Device. The waits are in wait.ts, the presses in press.ts,
// visits in visit.ts, and the checks of what the page shows in check.ts. The window sizes are in boxes.ts, the
// device's settings and the app's theme in settings.ts, the layers in layers.ts. Everything a person
// does goes through the device; the page is only read, except for what a scenario sets up and does
// not test (a link followed while the network is cut).
import type { Step } from '../config/schema.ts';
import { type Device, Unsupported } from '../devices/device.ts';
import { messageOf } from '../errors.ts';
import { maybeContext, skip } from './context.ts';
import { fatal, path, until } from './wait.ts';
import { eitherInReach, letGo, onceFree, pressSteadily, sought, steady } from './press.ts';

export const describeStep = (step: Step) =>
	[
		step.do,
		'css' in step ? step.css : 'path' in step ? step.path : 'key' in step ? step.key : 'to' in step ? step.to : '',
		'text' in step && step.text ? `"${step.text}"` : '',
		'value' in step ? step.value : ''
	]
		.filter(Boolean)
		.join(' ');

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
