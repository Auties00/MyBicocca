import type { OtherTabs } from '#lib/offline/message.ts';
import { StorageNotAnswering } from './idb.ts';

/*
 * Whether another tab of the app is open that does not answer, for a sign-out whose storage gave no
 * answer: Chrome on Android stops a tab in the background with a transaction open, and every other
 * tab's write to that store then waits (idb.ts). The service worker counts the app's other tabs,
 * stopped ones too (`OtherTabs`); the tabs that answer on the session's channel within `ANSWER_MS` are
 * counted too. Only where the worker counts more than answered is one taken to be silent. Without a
 * worker (a first visit, a private window) or its count within `ANSWER_MS`, none is. A tab that has no
 * session channel yet (one that started hidden, or stands on the page for storage that gives no
 * answer) counts as silent too: the advice to close it is then harmless, if not the cause.
 */

/**
 * A sign-out whose storage gave no answer while another tab of the app is open and silent: the same
 * failure (nothing was removed, nothing claims it was), with the advice to close that tab and try again.
 */
export class AnotherTabSilent extends StorageNotAnswering {
	override name = 'AnotherTabSilent';
}

/** This page's mark on the session's channel, to tell its own answer from another tab's. */
export const PAGE_MARK = Math.random().toString(36).slice(2);

const CHANNEL = 'mybicocca-session';
const ANSWER_MS = 1000;
/** How long a page that is closing may still be counted. */
const CLOSING_MS = 500;

/** A tab asking who is there, and an answer to it. */
export type SessionPing =
	{ type: 'ping'; from: string } | { type: 'pong'; to: string; from: string };

export const isPing = (data: unknown): data is Extract<SessionPing, { type: 'ping' }> =>
	(data as Partial<SessionPing> | null)?.type === 'ping';

/** The other tabs the worker counts, or undefined without a worker or its answer in `ANSWER_MS`. */
async function counted(): Promise<number | undefined> {
	const worker = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker?.controller;
	if (!worker) return undefined;
	return new Promise((resolve) => {
		const port = new MessageChannel();
		const timer = setTimeout(() => resolve(undefined), ANSWER_MS);
		port.port1.onmessage = (event: MessageEvent<unknown>) => {
			clearTimeout(timer);
			port.port1.close();
			resolve(typeof event.data === 'number' ? event.data : undefined);
		};
		worker.postMessage({ type: 'other-tabs' } satisfies OtherTabs, [port.port2]);
	});
}

/** How many other tabs answer on the session's channel within `ANSWER_MS`. */
async function answering(): Promise<number> {
	if (typeof BroadcastChannel === 'undefined') return 0;
	const channel = new BroadcastChannel(CHANNEL);
	const heard = new Set<string>();
	channel.onmessage = (event: MessageEvent<unknown>) => {
		const answer = event.data as Partial<SessionPing> | null;
		if (
			answer?.type === 'pong' &&
			answer.to === PAGE_MARK &&
			answer.from &&
			answer.from !== PAGE_MARK
		)
			heard.add(answer.from);
	};
	channel.postMessage({ type: 'ping', from: PAGE_MARK } satisfies SessionPing);
	await new Promise((resolve) => setTimeout(resolve, ANSWER_MS));
	channel.close();
	return heard.size;
}

/**
 * Whether the worker counts more of the app's other tabs than answer: one of them is silent. Counted
 * once more a moment later, so that a page that was just closing is not taken for one.
 */
export async function silentTab(): Promise<boolean> {
	const [others, answered] = await Promise.all([counted(), answering()]);
	if (others === undefined || others <= answered) return false;
	await new Promise((resolve) => setTimeout(resolve, CLOSING_MS));
	const again = await counted();
	return again !== undefined && again > answered;
}

/** The answer a tab gives on the session's channel to another tab asking who is there. */
export function pong(ping: Extract<SessionPing, { type: 'ping' }>): SessionPing {
	return { type: 'pong', to: ping.from, from: PAGE_MARK };
}
