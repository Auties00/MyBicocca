import type { Telemetry } from './telemetry.ts';

/** The catalog's pattern for an error's name. */
const ERROR_NAME = /^[A-Za-z_$][A-Za-z0-9_$.]{0,59}$/;

/** The most frames a reported stack keeps: where it was thrown, and a few callers. */
export const MAX_FRAMES = 8;

/** The most characters a reported stack has, as the catalog's `limits.maxStackChars`. */
export const MAX_STACK_CHARS = 600;

/** A script file's path, as built (`.js`) or served in development (`.ts`, `.svelte`). */
const SCRIPT = /\.(?:[cm]?js|ts|svelte)$/;

/** A frame's location at the end of a line: `<url>:<line>:<column>`, maybe in parentheses. */
const LOCATION = /(\S+):(\d+):(\d+)\)?\s*$/;

/**
 * The name an uncaught `error` is reported by: its class's (`TypeError`, `DataFailure`), never its
 * message. `Error` for anything that isn't an error or whose name the catalog wouldn't take.
 */
export function errorName(error: unknown): string {
	if (!(error instanceof Error)) return 'Error';
	const name = (error.constructor as { name?: unknown } | undefined)?.name;
	return typeof name === 'string' && ERROR_NAME.test(name) ? name : 'Error';
}

/**
 * `stack` reduced to where it ran: at most {@link MAX_FRAMES} frames of `path:line:column`, one
 * per line, each path without its origin, query or fragment, and at most {@link MAX_STACK_CHARS}
 * characters in all. The message and function names are dropped, and frames outside the app's
 * scripts (native code, `eval`, blobs, inline scripts) are skipped: they could carry anything.
 * `message`, which Chrome puts at the top, is cut out first, so nothing in it can pass for a
 * frame. Undefined when no frame is left.
 */
export function cleanStack(stack: unknown, message = ''): string | undefined {
	if (typeof stack !== 'string') return undefined;
	const text = message === '' ? stack : stack.split(message).join('');
	const frames: string[] = [];
	let length = 0;
	for (const line of text.split('\n')) {
		if (frames.length === MAX_FRAMES) break;
		const frame = frameOf(line);
		if (frame === undefined) continue;
		const added = length + (frames.length === 0 ? 0 : 1) + frame.length;
		if (added > MAX_STACK_CHARS) break;
		frames.push(frame);
		length = added;
	}
	return frames.length === 0 ? undefined : frames.join('\n');
}

/**
 * One stack line as `path:line:column`, or undefined for a line that isn't a frame of the app's
 * own scripts: those are the only addresses known to hold no ids.
 */
function frameOf(line: string): string | undefined {
	const match = LOCATION.exec(line.trim());
	if (match === null) return undefined;
	// `at f (url` in Chrome, `f@url` in Firefox and Safari: only a web address is a frame of ours.
	const start = match[1].search(/https?:\/\//);
	if (start === -1) return undefined;
	let path: string;
	try {
		path = new URL(match[1].slice(start)).pathname;
	} catch {
		return undefined;
	}
	// A page's own address (an inline script's frames) may hold ids; script files never do.
	return SCRIPT.test(path) ? `${path}:${match[2]}:${match[3]}` : undefined;
}

/** Errors already reported, so one SvelteKit and the window both see goes out once. */
const reported = new WeakSet<object>();

/**
 * Reports `error`, which nothing caught, as `uncaught_error`: its class's name, the screen, and
 * its stack cleaned by {@link cleanStack}. Never its message.
 */
export function reportUncaught(telemetry: Telemetry, error: unknown): void {
	if (!telemetry.enabled) return;
	// It runs from SvelteKit's `handleError`, which must never throw, and from the window's error
	// listener, where a throw would only raise another error: a stack or name getter that throws
	// costs this report alone.
	try {
		if (typeof error === 'object' && error !== null) {
			if (reported.has(error)) return;
			reported.add(error);
		}
		const screen = telemetry.currentScreen;
		telemetry.event(
			'uncaught_error',
			{ error_name: errorName(error), ...(screen === undefined ? {} : { screen }) },
			error instanceof Error ? cleanStack(error.stack, error.message) : undefined
		);
	} catch {
		// Not reported.
	}
}
