// What of a page load goes wrong, told to the site and kept for the report (setup.ts).
import { ERROR_PATH, type ErrorReport, NO_SOURCE } from './options.ts';

export const now = () => Math.round(performance.now());

/** A message and a stack from anything thrown or logged. */
function explain(value: unknown): { message: string; stack?: string } {
	if (value instanceof Error || (value && typeof value === 'object' && 'message' in value)) {
		const error = value as Error;
		return { message: `${error.name ?? 'Error'}: ${error.message}`, stack: error.stack };
	}
	if (typeof value === 'string') return { message: value };
	try {
		return { message: JSON.stringify(value) ?? String(value) };
	} catch {
		return { message: String(value) };
	}
}

/** Sends one report. A beacon outlives the page; where it is refused, fetch with keepalive. */
export function report(kind: ErrorReport['kind'], message: string, stack?: string) {
	const body: ErrorReport = {
		kind,
		page: location.pathname + location.search,
		message: message.slice(0, 2000),
		at: now()
	};
	// Not `Date`, which a scenario may have set (`clock`).
	if (performance.timeOrigin) body.thrown = Math.round(performance.timeOrigin + performance.now());
	if (stack) body.stack = stack.slice(0, 4000);
	const generation = window.__ciSetup?.generation;
	if (typeof generation === 'number') body.generation = generation;
	const text = JSON.stringify(body);
	try {
		if (navigator.sendBeacon?.(ERROR_PATH, text)) return;
	} catch {
		// Refused (too large, or no beacons here): fetch below.
	}
	fetch(ERROR_PATH, { method: 'POST', body: text, keepalive: true }).catch(() => {});
}

/** Notes what a page load depended on as it goes wrong: the app shows "500" and no more. */
export function note(what: string, detail: unknown) {
	const { message } = explain(detail);
	const trace = window.__ciTrace;
	if (!trace) return;
	trace.push(`${now()} ms ${what}: ${message}`);
	if (trace.length > 200) trace.shift();
}

export function guarded(part: string, run: () => void) {
	try {
		run();
	} catch (error) {
		const { message, stack } = explain(error);
		note('setup ' + part, error);
		report('setup', part + ': ' + message, stack);
	}
}

/** Errors, rejections and console.error, reported; the page's trace noted. */
export function reporting() {
	// A ResizeObserver that answers a frame late is reported as an error, and older browsers do so a
	// few times over one resize. Only a loop goes on.
	let late: number[] = [];
	addEventListener('error', (event) => {
		if (!event.message) return;
		if (event.message.startsWith('ResizeObserver loop')) {
			late = [...late, performance.now()].filter((at) => performance.now() - at < 1000);
			if (late.length < 20) return;
		}
		const error = event.error as Error | undefined;
		// Where it was thrown, when it has no stack: nowhere for a script whose errors the browser keeps
		// to itself ("Script error.": another origin's, or one the web inspector ran).
		const where = event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : NO_SOURCE;
		report('exception', event.message, error?.stack || where);
	});
	// After the page's own listeners: one that recovers (a reload) takes the rejection from the report.
	addEventListener('unhandledrejection', (event) =>
		setTimeout(() => {
			if (event.defaultPrevented) return;
			const { message, stack } = explain(event.reason);
			report('rejection', 'Unhandled ' + message, stack);
		})
	);
	const log = console.error;
	console.error = function (...args: unknown[]) {
		try {
			const parts = args.map(explain);
			for (const one of args) if (one instanceof Error) note('caught', one);
			report(
				'console',
				parts.map((p) => p.message).join(' '),
				parts.find((p) => p.stack)?.stack
			);
		} catch {
			// Reporting must never break the page's own logging.
		}
		return log.apply(console, args);
	};
	// A recording that would not play: the player says only that something went wrong.
	addEventListener(
		'error',
		(event) => {
			// Never throws into the page's errors (see `inputs`): an event whose target is denied.
			try {
				const media = event.target;
				if (media instanceof HTMLMediaElement)
					note(
						'media',
						`${media.error?.code} ${media.error?.message} (${media.currentSrc.slice(0, 80)})`
					);
			} catch {
				// Not a recording of the page's.
			}
		},
		true
	);
	addEventListener('vite:preloadError', (event: Event & { payload?: unknown }) =>
		note('code', event.payload)
	);
}
