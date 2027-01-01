// Waits poll. A poll keeps going through a document that unloads or a call that fails for a moment
// (the next reading decides), but never through a dead browser, an abandoned lease or a skip.
import { setTimeout as delay } from 'node:timers/promises';
import { Abandoned, type Device, Unsupported } from '../devices/device.ts';
import { TimedOut } from '../core/errors.ts';
import { firstLine } from '../errors.ts';
import { GivenUp, isDeath, Skip } from './context.ts';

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

/** `until`, saying where the page stood (`pageState`) when it runs out. */
export async function untilSaying<T>(d: Device, read: () => Promise<T>, ok: (value: T) => boolean, what: string, timeout?: number): Promise<T> {
	return until(read, ok, what, timeout).catch(async (error: unknown) => {
		if (!(error instanceof TimedOut)) throw error;
		throw Error(error.message + (await pageState(d)), { cause: error });
	});
}

/** The page's path (and query, which some steps' patterns name). */
export async function path(d: Device): Promise<string> {
	const url = new URL(await d.call('url', [], { again: true }));
	return url.pathname;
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
