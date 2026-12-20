// Calls of the page's bundle (`window.__ci`) in one browser's windows, by the way the browser runs
// scripts: Chromium through a DevTools connection of our own (cdp.ts), checking the document the call
// was meant for; Firefox in the document's realm (BiDi), whose end counts as an unload; classic
// WebDriver as a job in the page, polled. A call is never repeated and never holds the driver: it
// waits on the events that end it (an unload, a dialog), which this module follows per browser.
import { setTimeout as delay } from 'node:timers/promises';
import { Timeout, within } from '../../time.ts';
import { DeviceDied, type CallOptions } from '../device.ts';
import type { Engine } from './capabilities.ts';
import { targetIdOf, type CdpTarget } from './cdp.ts';
import { isDead, isUnloaded } from './errors.ts';
import { checkpoint } from './lease.ts';
import { CALL, ORIGIN, POLL, START } from './scripts.ts';
import { firstLine } from '../../errors.ts';

type Session = WebdriverIO.Browser;
type Answer = { missing?: boolean; moved?: boolean; state?: string; value?: unknown };

/** A page call made while one of the page's dialogs (alert, confirm, prompt) is open. */
export class DialogOpen extends Error {
	override name = 'DialogOpen';
	readonly text: string;
	constructor(text: string) {
		super(`A dialog is open over the page: "${text}"`);
		this.text = text;
	}
}

/** What a call needs of the window it is made in. */
interface CallWindow {
	readonly engine: Engine;
	/** The window's handle: its BiDi context, and (see `targetIdOf`) its DevTools target. */
	readonly handle: string;
	live(): Session;
	/** The session, with this window the current one. */
	on(): Promise<Session>;
	devtools(): Promise<CdpTarget>;
	alive(): Promise<boolean>;
}

/** The calls running in one browser's windows, and the events that end them. */
export class PageCalls {
	/**
	 * Calls waiting in a page, by what ends them: a realm (Firefox's document), a window. Each ends
	 * with the error its event means (an unload, a dialog).
	 */
	readonly #waiting = new Map<string, Set<(error: Error) => void>>();
	/** Firefox: documents calls saw unload (a cached one keeps its realm), never called again. */
	readonly #endedRealms = new Set<string>();
	/** Dialogs open now, by window, with their text. */
	readonly #dialogs = new Map<string, string>();
	#jobs = 0;
	#scriptTimeout = 0;

	async call(
		w: CallWindow,
		name: string,
		args: unknown[],
		{ timeout = 30_000, again = false }: CallOptions
	): Promise<unknown> {
		const end = Date.now() + timeout;
		const late = () => Error(`window.__ci.${name} did not answer in ${timeout} ms`);
		const unloaded = (cause?: unknown) =>
			Error(
				`The document unloaded during window.__ci.${name}${cause ? ` (${firstLine(cause)})` : ''}`,
				{ cause }
			);
		for (;;) {
			checkpoint();
			const left = end - Date.now();
			if (left <= 0) throw late();
			let result: Answer;
			try {
				result = await this.#once(w, name, args, left, again);
			} catch (error) {
				if (error instanceof DialogOpen) throw error;
				const alert = String(error).match(
					/unexpected alert open:?\s*(?:\{Alert text\s*:\s*)?([^}\n]*)/i
				);
				if (alert) throw new DialogOpen(alert[1].trim());
				if (error instanceof DeviceDied) {
					// The browser itself, or only this page's script? A browser that answers is alive.
					if (await w.alive()) throw late();
					throw error;
				}
				if (isUnloaded(error)) {
					if (!again) throw unloaded(error);
					await delay(150);
					continue;
				}
				// The page's own deadline: the browser answered, the call did not finish.
				if (/timed out/i.test(String(error)) && !isDead(error)) throw late();
				throw error;
			}
			// Every answer is an object: anything else is a document that went away mid-call, which
			// some drivers report as an empty result rather than an error.
			const answered =
				typeof result === 'object' &&
				result !== null &&
				('value' in result || 'missing' in result || 'moved' in result);
			if (!answered || result.moved) {
				// What the driver gave back, so a result misread as an unload shows itself.
				if (!again)
					throw unloaded(
						Error(
							`The driver answered ${answered ? 'that the document moved' : (JSON.stringify(result) ?? String(result))}`
						)
					);
				await delay(150);
				continue;
			}
			if (result.missing) {
				if (!again)
					throw Error(
						`This document has no window.__ci (${await w
							.live()
							.getUrl()
							.catch(() => '?')})`
					);
				await delay(150);
				continue;
			}
			return result.value;
		}
	}

	/** One attempt at a call, by the way this browser runs scripts (this file's head). */
	async #once(
		w: CallWindow,
		name: string,
		args: unknown[],
		timeout: number,
		again: boolean
	): Promise<Answer> {
		const s = await w.on();
		const hung = () => new DeviceDied(`The browser did not answer in ${timeout + 30_000} ms`);
		this.#noDialog(w.handle);
		if (w.engine === 'chromium') {
			const devtools = await w.devtools();
			const evaluate = async (body: string, values: unknown[], limit: number) => {
				const reply = await this.#waitOn(
					[w.handle],
					devtools.send<{
						result?: { value?: unknown };
						exceptionDetails?: { text?: string; exception?: { description?: string } };
					}>(
						'Runtime.evaluate',
						{
							expression: `(function () {\n${body}\n}).apply(null, ${JSON.stringify(values)})`,
							awaitPromise: true,
							returnByValue: true
						},
						limit
					)
				).catch(async (error: unknown) => {
					// No answer: a dialog the events missed, or a browser that stopped answering.
					if (!/no answer in/.test(String(error))) throw error;
					const dialog = await dialogText(() => w.live());
					if (dialog !== undefined) throw new DialogOpen(dialog);
					throw hung();
				});
				if (reply.exceptionDetails)
					throw Error(
						'javascript error: ' +
							(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text ?? '')
					);
				return reply.result?.value;
			};
			// The document the call is meant for, unless any will do.
			const expected = again ? null : ((await evaluate(ORIGIN, [], 10_000)) as number);
			checkpoint();
			return (await evaluate(CALL, [name, args, expected, timeout], timeout + 30_000)) as Answer;
		}
		if (s.isBidi) {
			// The document's realm: the call runs there or nowhere, and its end is an unload.
			// A document a call saw unload stays current until the next one commits: wait for that one.
			let realm: string | undefined;
			for (const until = Date.now() + timeout; ;) {
				checkpoint();
				const { realms } = await s.scriptGetRealms({ context: w.handle, type: 'window' });
				realm = realms.find((r) => !(r as { sandbox?: string }).sandbox)?.realm;
				if (realm && !this.#endedRealms.has(realm)) break;
				if (Date.now() > until) throw Error('no such realm: the next document never came');
				await delay(100);
			}
			try {
				const call = s.scriptCallFunction({
					functionDeclaration: `async function () {\nreturn JSON.stringify(await (function () {\n${CALL}\n}).apply(null, ${JSON.stringify([name, args, null, timeout])}));\n}`,
					awaitPromise: true,
					target: { realm }
				});
				// Its realm ending, its window navigating (a cached document keeps its realm) and a
				// dialog opening each end the wait.
				const reply = await within(
					() => this.#waitOn([realm, w.handle], call),
					timeout + 30_000,
					'The call'
				).catch((error: unknown) => {
					throw error instanceof Timeout ? hung() : error;
				});
				if (reply.type === 'exception')
					throw Error(
						'javascript error: ' +
							String((reply.exceptionDetails.exception as { value?: unknown }).value ?? '') +
							' ' +
							reply.exceptionDetails.text
					);
				const value = (reply.result as { value?: string }).value;
				return value === undefined ? (undefined as never) : (JSON.parse(value) as Answer);
			} catch (error) {
				if (isUnloaded(error)) this.#endedRealms.add(realm);
				throw error;
			}
		}
		// Classic WebDriver: a job in the page, polled, so that no request waits for the call.
		const id = `ci${++this.#jobs}`;
		await this.#setScriptTimeout(s, 30_000);
		const started = (await s.executeScript(START, [name, args as object, timeout, id])) as
			{ started: true; origin: number } | Answer;
		if (!('started' in started)) return started;
		const deadline = Date.now() + timeout + 30_000;
		for (;;) {
			checkpoint();
			const poll = (await (await w.on()).executeScript(POLL, [id, started.origin])) as
				{ pending: true } | { error: string } | Answer;
			if ('error' in poll) throw Error('javascript error: ' + poll.error);
			if (!('pending' in poll)) return poll;
			if (Date.now() > deadline) throw hung();
			await delay(100);
		}
	}

	async #setScriptTimeout(s: Session, ms: number) {
		if (this.#scriptTimeout === ms) return;
		await s.setTimeouts(undefined, undefined, ms);
		this.#scriptTimeout = ms;
	}

	/** Ends every call waiting on `key` (a realm or a window) with `error`. */
	#endWaits(key: string, error: Error) {
		for (const end of this.#waiting.get(key) ?? []) end(error);
		this.#waiting.delete(key);
	}

	/** Races `work` against the events that end a call waiting on these keys. */
	async #waitOn<T>(keys: string[], work: Promise<T>): Promise<T> {
		let end!: (error: Error) => void;
		const ended = new Promise<never>((_, reject) => (end = reject));
		ended.catch(() => {});
		for (const key of keys) {
			const set = this.#waiting.get(key) ?? new Set();
			set.add(end);
			this.#waiting.set(key, set);
		}
		try {
			return await Promise.race([work, ended]);
		} finally {
			for (const key of keys) this.#waiting.get(key)?.delete(end);
		}
	}

	/** Fails at once when a dialog is open over this window: a call would wait behind it. */
	#noDialog(handle: string) {
		const known = this.#dialogs.get(handle) ?? this.#dialogs.get(targetIdOf(handle));
		if (known !== undefined) throw new DialogOpen(known);
	}

	#dialogOpened(key: string, text: string) {
		this.#dialogs.set(key, text);
		this.#endWaits(key, new DialogOpen(text));
	}

	/**
	 * A session started: its script timeout is the one the start set, and on BiDi its events end the
	 * calls they concern.
	 */
	async follow(s: Session) {
		this.#scriptTimeout = 30_000;
		if (!s.isBidi) return;
		// WebdriverIO dismisses every dialog of a BiDi session unless someone listens for them: this
		// listener keeps them open, so that a call fails naming one and `popups.answer` declines it.
		s.on('dialog', () => {});
		// Each event on its own: a release that lacks one still gets the others.
		for (const event of [
			'script.realmDestroyed',
			'browsingContext.navigationStarted',
			'browsingContext.userPromptOpened',
			'browsingContext.userPromptClosed'
		])
			await within(() => s.sessionSubscribe({ events: [event] }), 10_000, event).catch(() => {});
		const unloaded = () => Error('The document unloaded: its realm ended, or its window navigated');
		s.on('script.realmDestroyed', ({ realm }: { realm: string }) =>
			this.#endWaits(realm, unloaded())
		);
		// A document kept in the back-forward cache keeps its realm: the navigation is the unload.
		s.on('browsingContext.navigationStarted', ({ context }: { context: string }) =>
			this.#endWaits(context, unloaded())
		);
		s.on(
			'browsingContext.userPromptOpened',
			({ context, message }: { context: string; message?: string }) =>
				this.#dialogOpened(context, message ?? '')
		);
		s.on('browsingContext.userPromptClosed', ({ context }: { context: string }) => {
			this.#dialogs.delete(context);
		});
	}

	/** Follows the dialogs of one window through a DevTools connection to it (Chromium). */
	watch(target: CdpTarget, handle: string) {
		target.on('Page.javascriptDialogOpening', ({ message }) =>
			this.#dialogOpened(handle, String(message ?? ''))
		);
		target.on('Page.javascriptDialogClosed', () => this.#dialogs.delete(handle));
	}

	/** Our own navigation: a document the cache gives back may be one a call saw unload, and it answers again. */
	navigated() {
		this.#endedRealms.clear();
	}

	/**
	 * The dialog over a window was answered through the driver: forgotten now, not when the
	 * browser's event about it arrives, which may be after the next call.
	 */
	answered(handle: string) {
		this.#dialogs.delete(handle);
		this.#dialogs.delete(targetIdOf(handle));
	}

	/** The browser stopped: every call waiting ends, and no dialog is open. */
	stopped() {
		for (const key of [...this.#waiting.keys()])
			this.#endWaits(key, new DeviceDied('The browser was stopped'));
		this.#dialogs.clear();
	}
}

/** Asks the driver whether a dialog is open, for a call that got no answer. */
async function dialogText(live: () => Session): Promise<string | undefined> {
	try {
		return await within(() => live().getAlertText(), 10_000, 'Reading the dialog');
	} catch {
		return undefined;
	}
}
