// The two ways the device reaches the page's bundle (`window.__ci`): a WebDriver session
// (chromedriver through Appium's web context, or geckodriver), or the in-page probe over the site's
// WebSocket for browsers whose driver is not proven yet. Either way a page function is called by
// name, with JSON arguments; no function source is ever sent.
import { setTimeout as delay } from 'node:timers/promises';
import type { PageApi } from '../../page/index.ts';
import { ProbeError, type Probe } from '../../site/contract.ts';
import { DeviceDied, type CallOptions } from '../device.ts';

export const DEFAULT_TIMEOUT = 30_000;

/** Errors that mean the browser or its driver is gone, not that the page said no. */
const DEAD =
	/invalid session id|session (?:is )?(?:deleted|either terminated|not created)|chrome not reachable|disconnected:|cannot connect to (?:chrome|renderer)|ECONNREFUSED|ECONNRESET|socket hang up|UND_ERR_SOCKET|instrumentation process is not running|uiautomator2 server|not reachable|Tried to run command without establishing a connection|Failed to decode response from marionette|Process unexpectedly closed/i;

/** Errors that mean the document went away during the call (a navigation), so the next may answer. */
const UNLOADED =
	/__ci is not ready|Execution context was destroyed|Inspected target navigated or closed|target frame detached|cannot determine loading status|document unloaded|Document was unloaded|navigated|no such execution context|Cannot find context with specified id|unexpected alert open|JavaScript execution context|frame was detached|Node with given id does not belong to the document/i;

export function isDead(error: unknown): boolean {
	return error instanceof DeviceDied || DEAD.test(String((error as Error)?.message ?? error));
}

export function isUnloaded(error: unknown): boolean {
	return UNLOADED.test(String((error as Error)?.message ?? error));
}

/** Turns a driver's error into DeviceDied when the browser or driver is gone. */
export function classify(error: unknown, what: string): Error {
	if (error instanceof DeviceDied) return error;
	if (isDead(error)) return new DeviceDied(`${what}: ${(error as Error).message}`, { cause: error });
	return error instanceof Error ? error : Error(String(error));
}

/** What `within` throws: the work may still be running, the caller no longer waits for it. */
export class Timeout extends Error {
	override name = 'Timeout';
}

/** Rejects after `ms` with a message saying what took too long. */
export async function within<T>(ms: number, what: string, work: Promise<T>): Promise<T> {
	let timer: NodeJS.Timeout | undefined;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Timeout(`${what} did not answer within ${ms} ms`)), ms);
	});
	// A late failure of work nobody waits for any more is not an unhandled rejection.
	work.catch(() => {});
	try {
		return await Promise.race([work, timeout]);
	} finally {
		clearTimeout(timer);
	}
}

export interface PageChannel {
	readonly kind: 'webdriver' | 'probe';
	call(name: keyof PageApi, args: unknown[], options?: CallOptions): Promise<unknown>;
	/** A token that changes with each new document. */
	document(): Promise<string>;
	/** Resolves once a document other than `after` answers. */
	next(after: string, timeout?: number): Promise<void>;
	alive(): Promise<boolean>;
}

// Fixed scripts: they call the bundle by name, or read the document's identity. Nothing else is sent.
const CALL =
	'var c = window.__ci; var n = arguments[0];' +
	' if (!c || typeof c[n] !== "function") throw new Error("__ci is not ready");' +
	' return c[n].apply(c, arguments[1]);';
const IDENTITY = 'return performance.timeOrigin + " " + location.href + " " + (window.__ci ? "ready" : "loading");';

/**
 * Runs WebDriver commands in the session's web context. The device serialises them with context
 * switches, and gives up on (and frees the queue from) work still running after `limit` ms, which
 * means the driver is wedged: DeviceDied.
 */
export type InWeb = <T>(work: (browser: WebdriverIO.Browser) => Promise<T>, limit?: number) => Promise<T>;

/** Beyond the browser's own script timeout, how long the driver may take to say it passed. */
const GRACE = 20_000;

export class WebDriverChannel implements PageChannel {
	readonly kind = 'webdriver';

	readonly web: InWeb;

	constructor(web: InWeb) {
		this.web = web;
	}

	async call(name: keyof PageApi, args: unknown[], options: CallOptions = {}): Promise<unknown> {
		const timeout = options.timeout ?? DEFAULT_TIMEOUT;
		const end = Date.now() + timeout;
		for (;;) {
			const left = Math.max(1000, end - Date.now());
			try {
				// The browser ends the script itself when its time is up, so no command outlives the call.
				return await this.web(async (b) => {
					await b.setTimeouts(undefined, undefined, left);
					return b.execute(CALL, name, args);
				}, left + GRACE);
			} catch (error) {
				const failure = classify(error, `Calling ${String(name)}`);
				if (failure instanceof DeviceDied) throw failure;
				if (/script timeout|timed out/i.test(failure.message))
					throw Error(`The page's ${String(name)} did not answer within ${timeout} ms`, { cause: error });
				if (!isUnloaded(error)) throw failure;
				if (!options.again) throw Error(`The document unloaded during ${String(name)}: ${failure.message}`, { cause: error });
				if (Date.now() > end) throw Error(`No document answered ${String(name)} within ${timeout} ms: ${failure.message}`);
				await delay(200);
			}
		}
	}

	async document(): Promise<string> {
		try {
			return await this.web((b) => b.execute(IDENTITY) as Promise<string>, 15_000);
		} catch (error) {
			const failure = classify(error, 'Reading the document');
			if (failure instanceof DeviceDied) throw failure;
			return 'unknown';
		}
	}

	async next(after: string, timeout = 45_000): Promise<void> {
		const end = Date.now() + timeout;
		for (;;) {
			const now = await this.document();
			if (now !== 'unknown' && now.split(' ')[0] !== after.split(' ')[0] && now.endsWith(' ready')) return;
			if (Date.now() > end) throw Error(`No new document within ${timeout} ms (still ${now})`);
			await delay(250);
		}
	}

	/** Waits until the document has the bundle, after a navigation the driver started. */
	async ready(timeout = 45_000): Promise<void> {
		const end = Date.now() + timeout;
		for (;;) {
			const now = await this.document();
			if (now.endsWith(' ready')) return;
			if (Date.now() > end) throw Error(`The page did not become interactive within ${timeout} ms (${now})`);
			await delay(250);
		}
	}

	async alive(): Promise<boolean> {
		try {
			await this.web((b) => b.execute('return 1'), 15_000);
			return true;
		} catch (error) {
			// A page between documents is alive; a dead session, or one that does not answer, is not.
			return !isDead(error) && !(error instanceof Timeout);
		}
	}
}

export class ProbeChannel implements PageChannel {
	readonly kind = 'probe';

	readonly probe: Probe;
	/** Whether the browser's process still runs: a silent probe may mean it died. */
	readonly running: () => Promise<boolean>;

	constructor(probe: Probe, running: () => Promise<boolean>) {
		this.probe = probe;
		this.running = running;
	}

	async call(name: keyof PageApi, args: unknown[], options: CallOptions = {}): Promise<unknown> {
		const timeout = options.timeout ?? DEFAULT_TIMEOUT;
		const end = Date.now() + timeout;
		for (;;) {
			const generation = this.probe.generation;
			try {
				return await this.probe.call(name, args as never, Math.max(1000, end - Date.now()));
			} catch (error) {
				if (!(error instanceof ProbeError)) throw error;
				if (error.kind === 'timeout') throw Error(`The page's ${String(name)} did not answer within ${timeout} ms`);
				if (error.kind === 'unloaded' && !options.again)
					throw Error(`The document unloaded during ${String(name)}`, { cause: error });
				if (Date.now() > end || !(await this.running()))
					throw (await this.running())
						? Error(`No document answered ${String(name)} within ${timeout} ms (${error.kind})`)
						: new DeviceDied(`The browser stopped running during ${String(name)}`);
				await this.probe.next(generation, Math.max(1000, end - Date.now())).catch(() => {});
			}
		}
	}

	async document(): Promise<string> {
		return String(this.probe.generation);
	}

	async next(after: string, timeout = 45_000): Promise<void> {
		await this.probe.next(Number(after), timeout);
	}

	async alive(): Promise<boolean> {
		if (!(await this.running())) return false;
		try {
			await this.probe.call('url', [] as never, 15_000);
			return true;
		} catch (error) {
			// Between documents the probe is silent for a moment: the next one decides.
			if (error instanceof ProbeError && error.kind !== 'timeout') {
				await this.probe.next(this.probe.generation, 20_000).catch(() => {});
				return this.probe.call('url', [] as never, 10_000).then(
					() => true,
					() => false
				);
			}
			return false;
		}
	}
}
