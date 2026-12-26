import { MOODLE_AUTH_CHANNEL, type MoodleAuthChannelMessage } from '#lib/api/auth/moodleAuth.ts';
import { routeSignInMessage, type SignInMessageAction } from './moodleSignInProtocol.ts';

/*
 * The messages between the E-Learning sign-in and the tab waiting for it: on the origin's channel,
 * and to the window that opened the sign-in, where a browser constrains the channel. What they
 * mean is `moodleSignInProtocol.ts`'s.
 */

/** Said once more after this: the tab being woken may still be attaching its listener. */
const RESEND_AFTER_MS = 150;

export interface DeliveryOptions {
	timeoutMs: number;
	/** To the window that opened this one alone, never the channel any tab of the origin hears. */
	openerOnly?: boolean;
	/** Stops waiting, as if nobody answered (the page going away). */
	signal?: AbortSignal;
}

/** Says `payload` to the tab waiting for the sign-in: whether it answers (`answers`) in time. */
export function deliverToOpener(
	payload: MoodleAuthChannelMessage,
	answers: (message: MoodleAuthChannelMessage) => boolean,
	{ timeoutMs, openerOnly = false, signal }: DeliveryOptions
): Promise<boolean> {
	return new Promise((resolve) => {
		const origin = window.location.origin;
		let channel: BroadcastChannel | undefined;
		let done = false;
		const finish = (answered: boolean) => {
			if (done) return;
			done = true;
			clearTimeout(resend);
			clearTimeout(timeout);
			window.removeEventListener('message', onWindowMessage);
			signal?.removeEventListener('abort', onAbort);
			channel?.close();
			resolve(answered);
		};
		const heard = (data: unknown) => {
			const message = data as MoodleAuthChannelMessage | null;
			if (message && answers(message)) finish(true);
		};
		const onWindowMessage = (event: MessageEvent<unknown>) => {
			if (event.origin === origin) heard(event.data);
		};
		const onAbort = () => finish(false);
		window.addEventListener('message', onWindowMessage);
		signal?.addEventListener('abort', onAbort);
		if (!openerOnly && typeof BroadcastChannel === 'function') {
			channel = new BroadcastChannel(MOODLE_AUTH_CHANNEL);
			channel.onmessage = (event: MessageEvent<unknown>) => heard(event.data);
		}
		const dispatch = () => {
			channel?.postMessage(payload);
			try {
				const opener = window.opener as Window | null;
				if (opener && !opener.closed) opener.postMessage(payload, origin);
			} catch {
				// An opener of another origin cannot be told.
			}
		};
		dispatch();
		const resend = setTimeout(dispatch, RESEND_AFTER_MS);
		const timeout = setTimeout(() => finish(false), timeoutMs);
		if (signal?.aborted) finish(false);
	});
}

/** How a tab answers a sign-in: `ack` once it has what it came for, `taking` at once while it takes the tokens. */
export type SignInAnswer = 'ack' | 'taking';

/** How often the sign-in looks whether the window that opened it has closed. */
const OPENER_CHECK_MS = 500;

export interface WakeOptions {
	/** How long the tab holding the state has to answer at all. */
	timeoutMs: number;
	/** How long it has, once it said it is taking the tokens, to say it has. */
	takingMs: number;
	/** Told once, when the tab says it is taking them. */
	onTaking?: () => void;
	/** Stops waiting, as if nobody answered (the page going away). */
	signal?: AbortSignal;
}

/**
 * Wakes the tab holding `state` (`ready`, as `deliverToOpener` says it): whether its `ack` comes within
 * `timeoutMs`; or, once it said `taking`, within `takingMs` of that, false at once when it says it
 * `left` (its page going) or the window that opened this one closes. One listener throughout, so an
 * `ack` right after `taking` is never missed.
 */
export function wakeTaker(
	state: string,
	{ timeoutMs, takingMs, onTaking, signal }: WakeOptions
): Promise<boolean> {
	return new Promise((resolve) => {
		const origin = window.location.origin;
		const payload: MoodleAuthChannelMessage = { type: 'ready', state };
		let channel: BroadcastChannel | undefined;
		let done = false;
		let taking = false;
		let watch: ReturnType<typeof setInterval> | undefined;
		const opener = window.opener as Window | null;
		const finish = (answered: boolean) => {
			if (done) return;
			done = true;
			clearTimeout(resend);
			clearTimeout(timeout);
			clearInterval(watch);
			window.removeEventListener('message', onWindowMessage);
			signal?.removeEventListener('abort', onAbort);
			channel?.close();
			resolve(answered);
		};
		const heard = (data: unknown) => {
			const message = data as MoodleAuthChannelMessage | null;
			if (
				!message ||
				typeof message !== 'object' ||
				!('state' in message) ||
				message.state !== state
			)
				return;
			if (message.type === 'ack') finish(true);
			else if (message.type === 'left' && taking) finish(false);
			else if (message.type === 'taking' && !taking) {
				taking = true;
				clearTimeout(timeout);
				timeout = setTimeout(() => finish(false), takingMs);
				watch = setInterval(() => {
					try {
						if (opener?.closed) finish(false);
					} catch {
						// An opener that cannot be asked is not taken for closed.
					}
				}, OPENER_CHECK_MS);
				onTaking?.();
			}
		};
		const onWindowMessage = (event: MessageEvent<unknown>) => {
			if (event.origin === origin) heard(event.data);
		};
		const onAbort = () => finish(false);
		window.addEventListener('message', onWindowMessage);
		signal?.addEventListener('abort', onAbort);
		if (typeof BroadcastChannel === 'function') {
			channel = new BroadcastChannel(MOODLE_AUTH_CHANNEL);
			channel.onmessage = (event: MessageEvent<unknown>) => heard(event.data);
		}
		const dispatch = () => {
			channel?.postMessage(payload);
			try {
				if (opener && !opener.closed) opener.postMessage(payload, origin);
			} catch {
				// An opener of another origin cannot be told.
			}
		};
		dispatch();
		const resend = setTimeout(dispatch, RESEND_AFTER_MS);
		let timeout = setTimeout(() => finish(false), timeoutMs);
		if (signal?.aborted) finish(false);
	});
}

/** Says that this tab's page goes before it answered the sign-ins under `states`: they stop waiting for it. */
export function sayLeft(states: Iterable<string>): void {
	if (typeof BroadcastChannel !== 'function') return;
	const channel = new BroadcastChannel(MOODLE_AUTH_CHANNEL);
	for (const state of states)
		channel.postMessage({ type: 'left', state } satisfies MoodleAuthChannelMessage);
	channel.close();
}

export interface SignInListener {
	/** Whether a sign-in's state is one this tab opened. */
	accepts: (state: string) => boolean;
	/** The window this tab opened the sign-in in, if any: only it is heard without a state. */
	ownPopup: () => Window | null;
	/** What to do with a message, and how to answer the sign-in that sent it (`ack` unless said). */
	onAction: (action: SignInMessageAction, reply: (answer?: SignInAnswer) => void) => void;
}

/*
 * The answer names the state the message came with: the sign-in takes no other, so an answer can't
 * be meant for it unless it says its state back. `taking` is said only to a sign-in under a state.
 */
function answerTo(
	action: SignInMessageAction,
	answer: SignInAnswer = 'ack'
): MoodleAuthChannelMessage {
	const state = action.kind === 'ignore' ? undefined : action.state;
	return answer === 'taking' && state !== undefined
		? { type: 'taking', state }
		: { type: 'ack', state };
}

/** Hears the sign-ins on the channel and from their windows, until the returned function is called. */
export function listenForSignIn({ accepts, ownPopup, onAction }: SignInListener): () => void {
	const origin = window.location.origin;
	let channel: BroadcastChannel | undefined;
	let stopped = false;
	if (typeof BroadcastChannel === 'function') {
		const opened = new BroadcastChannel(MOODLE_AUTH_CHANNEL);
		opened.onmessage = (event: MessageEvent<unknown>) => {
			const action = routeSignInMessage(event.data, accepts, false);
			onAction(action, (answer) => {
				// An answer can come after the tokens are read, when this tab may have stopped listening;
				// the sign-in still waits for it, so it goes out on a channel of its own.
				if (!stopped) return opened.postMessage(answerTo(action, answer));
				const late = new BroadcastChannel(MOODLE_AUTH_CHANNEL);
				late.postMessage(answerTo(action, answer));
				late.close();
			});
		};
		channel = opened;
	}
	const onWindowMessage = (event: MessageEvent<unknown>) => {
		if (event.origin !== origin) return;
		const source = event.source as Window | null;
		const fromOwnPopup = source !== null && source === ownPopup();
		const action = routeSignInMessage(event.data, accepts, fromOwnPopup);
		onAction(action, (answer) => {
			try {
				source?.postMessage(answerTo(action, answer), origin);
			} catch {
				// The sign-in's window is gone.
			}
		});
	};
	window.addEventListener('message', onWindowMessage);
	return () => {
		stopped = true;
		window.removeEventListener('message', onWindowMessage);
		channel?.close();
	};
}

/**
 * Calls `back` as the tab is shown again: focused, made visible, or shown from the back-forward
 * cache (`restored`, the page as it was when it left). Until the returned function is called.
 */
export function onReturnToTab(back: (restored: boolean) => void): () => void {
	const shown = () => {
		if (document.visibilityState !== 'hidden') back(false);
	};
	const pageShown = (event: PageTransitionEvent) => {
		if (event.persisted) back(true);
		else shown();
	};
	window.addEventListener('focus', shown);
	window.addEventListener('pageshow', pageShown);
	document.addEventListener('visibilitychange', shown);
	return () => {
		window.removeEventListener('focus', shown);
		window.removeEventListener('pageshow', pageShown);
		document.removeEventListener('visibilitychange', shown);
	};
}
