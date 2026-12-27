import type { CfDurableObjectNamespace } from './browser/cfTypes.ts';

/*
 * Browsers send a request again by themselves when its connection drops before the answer: Chromium over
 * HTTP/1.1 does so with a POST too, and an order then goes out twice while the app sees one failure. The app
 * gives each request that changes something a random key, which the browser's own repeat brings along; the
 * relay lets each key through once. An object per key says which came first, for all data centres.
 */

/** Longer than a browser holds on to a request it may repeat. */
const KEPT_MS = 10 * 60_000;
/**
 * How long a request waits to hear that it is the first: an object that has to start may need more than
 * a second. One that has said nothing by then holds it up no longer. It goes on unchecked, and so does
 * its repeat when that hears nothing either: better twice, which is rare, than an exam nobody can book.
 */
const CLAIM_MS = 5_000;
const KEY = /^[0-9a-f]{32}$/;

/**
 * Whether the request with `key` may be sent on: it is the first, or that can't be told. One without a key
 * (an app from before there was one) always may.
 */
export async function isFirst(
	keys: CfDurableObjectNamespace | undefined,
	key: string | null,
	claimMs = CLAIM_MS
): Promise<boolean> {
	if (keys === undefined || key === null || !KEY.test(key)) return true;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const claim = async () => {
		const response = await keys
			.get(keys.idFromName(key))
			.fetch('https://once.internal/', { method: 'POST' });
		return response.status !== 409;
	};
	// A claim that reached its object stops the repeat even when it is answered late, and never the request
	// that went on without it. One still on its way may be overtaken by the repeat's: then both go on.
	const late = new Promise<true>((resolve) => (timer = setTimeout(resolve, claimMs, true)));
	try {
		return await Promise.race([claim(), late]);
	} catch {
		return true;
	} finally {
		clearTimeout(timer);
	}
}

/** The part of a Durable Object's storage this one uses. */
interface OnceStorage {
	get(key: string): Promise<unknown>;
	put(key: string, value: unknown): Promise<void>;
	setAlarm(at: number): Promise<void>;
	deleteAll(): Promise<void>;
}

/**
 * One key: whoever asks first gets 204, everyone after it 409. It keeps that it was asked and nothing else,
 * and deletes that after ten minutes.
 */
export class SentOnce {
	readonly #storage: OnceStorage;
	#taken = false;

	constructor(state: { storage: OnceStorage }) {
		this.#storage = state.storage;
	}

	async fetch(): Promise<Response> {
		// Before anything is waited for: two at the same moment are told apart by it.
		const first = !this.#taken;
		this.#taken = true;
		if (!first || (await this.#storage.get('taken'))) return new Response(null, { status: 409 });
		await this.#storage.setAlarm(Date.now() + KEPT_MS);
		await this.#storage.put('taken', true);
		return new Response(null, { status: 204 });
	}

	async alarm(): Promise<void> {
		await this.#storage.deleteAll();
	}
}
