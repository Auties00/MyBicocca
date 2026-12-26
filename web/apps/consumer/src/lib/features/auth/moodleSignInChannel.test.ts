import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MoodleAuthChannelMessage } from '#lib/api/auth/moodleAuth.ts';
import {
	deliverToOpener,
	listenForSignIn,
	onReturnToTab,
	sayLeft,
	wakeTaker
} from './moodleSignInChannel.ts';
import { acknowledges, finishSignIn } from './moodleSignInProtocol.ts';

const ORIGIN = 'https://mybicocca.example';

/** The origin's channel, as every tab of it hears it: what each says, and a way to answer. */
class FakeChannel {
	static open: FakeChannel[] = [];
	readonly said: unknown[] = [];
	onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
	closed = false;
	constructor(readonly name: string) {
		FakeChannel.open.push(this);
	}
	postMessage(data: unknown) {
		// As a browser does: a closed channel refuses.
		if (this.closed) throw new DOMException('Channel is closed', 'InvalidStateError');
		this.said.push(data);
	}
	close() {
		this.closed = true;
	}
	/** Another tab saying `data`. */
	hear(data: unknown) {
		this.onmessage?.(new MessageEvent('message', { data }));
	}
}

/** The page's window: messages from other windows, and the one that opened it. */
function page(
	opener: { postMessage: (data: unknown, origin: string) => void; closed: boolean } | null
) {
	const target = new EventTarget();
	const win = Object.assign(target, { location: { origin: ORIGIN }, opener });
	vi.stubGlobal('window', win);
	return {
		/** A message from another window (`source`), of `origin`. */
		message(data: unknown, source: unknown = null, origin = ORIGIN) {
			const event = new MessageEvent('message', { data, origin });
			Object.defineProperty(event, 'source', { value: source });
			target.dispatchEvent(event);
		}
	};
}

const ready: MoodleAuthChannelMessage = { type: 'ready', state: 'abc' };
const answers = (message: MoodleAuthChannelMessage) =>
	message.type === 'ack' && message.state === 'abc';

beforeEach(() => {
	vi.useFakeTimers();
	FakeChannel.open = [];
	vi.stubGlobal('BroadcastChannel', FakeChannel);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('deliverToOpener', () => {
	it('says it on the channel and to the opener, once more after a moment, until answered', async () => {
		const opener = { postMessage: vi.fn(), closed: false };
		page(opener);
		const delivered = deliverToOpener(ready, answers, { timeoutMs: 1_500 });
		const [channel] = FakeChannel.open;
		expect(channel.said).toEqual([ready]);
		expect(opener.postMessage).toHaveBeenCalledWith(ready, ORIGIN);

		await vi.advanceTimersByTimeAsync(150);
		expect(channel.said).toEqual([ready, ready]);
		channel.hear({ type: 'ack', state: 'other' });
		channel.hear({ type: 'ack', state: 'abc' });
		expect(await delivered).toBe(true);
		expect(channel.closed).toBe(true);
	});

	it('takes the answer from the opener too, only from its own origin', async () => {
		const window = page({ postMessage: vi.fn(), closed: false });
		const delivered = deliverToOpener(ready, answers, { timeoutMs: 1_500 });
		window.message({ type: 'ack', state: 'abc' }, null, 'https://evil.example');
		await vi.advanceTimersByTimeAsync(100);
		window.message({ type: 'ack', state: 'abc' });
		expect(await delivered).toBe(true);
	});

	it('gives up when nobody answers in time, and an answer after it changes nothing', async () => {
		page(null);
		const delivered = deliverToOpener(ready, answers, { timeoutMs: 1_500 });
		await vi.advanceTimersByTimeAsync(1_500);
		expect(await delivered).toBe(false);
		const [channel] = FakeChannel.open;
		expect(channel.closed).toBe(true);
		channel.hear({ type: 'ack', state: 'abc' });
		expect(channel.said).toHaveLength(2);
	});

	it('says what is for the opener alone never on the channel', async () => {
		const opener = { postMessage: vi.fn(), closed: false };
		page(opener);
		const tokens: MoodleAuthChannelMessage = {
			type: 'tokens',
			tokens: { wsToken: 'ws', privateToken: 'private' }
		};
		const delivered = deliverToOpener(tokens, (message) => message.type === 'ack', {
			timeoutMs: 1_500,
			openerOnly: true
		});
		expect(FakeChannel.open).toEqual([]);
		expect(opener.postMessage).toHaveBeenCalledWith(tokens, ORIGIN);
		await vi.advanceTimersByTimeAsync(1_500);
		expect(await delivered).toBe(false);
	});

	it('stops waiting as the page goes', async () => {
		page(null);
		const leaving = new AbortController();
		const delivered = deliverToOpener(ready, answers, { timeoutMs: 1_500, signal: leaving.signal });
		leaving.abort();
		expect(await delivered).toBe(false);
	});
});

describe('wakeTaker', () => {
	const wake = (onTaking = vi.fn(), signal?: AbortSignal) =>
		wakeTaker('abc', { timeoutMs: 1_500, takingMs: 30_000, onTaking, signal });

	it('closes on the answer, as the sign-in always has', async () => {
		page(null);
		const woken = wake();
		const [channel] = FakeChannel.open;
		expect(channel.said).toEqual([ready]);
		channel.hear({ type: 'ack', state: 'abc' });
		expect(await woken).toBe(true);
	});

	it('waits for a tab that said it is taking the tokens, past the first 1.5 s, and says so once', async () => {
		page(null);
		const onTaking = vi.fn();
		const woken = wake(onTaking);
		const [channel] = FakeChannel.open;
		await vi.advanceTimersByTimeAsync(800);
		channel.hear({ type: 'taking', state: 'other' });
		expect(onTaking).not.toHaveBeenCalled();
		channel.hear({ type: 'taking', state: 'abc' });
		channel.hear({ type: 'taking', state: 'abc' });
		expect(onTaking).toHaveBeenCalledOnce();
		await vi.advanceTimersByTimeAsync(20_000);
		channel.hear({ type: 'ack', state: 'abc' });
		expect(await woken).toBe(true);
	});

	it('stops waiting for it as its page goes, as the window that opened it closes, or after 30 s', async () => {
		page(null);
		const left = wake();
		FakeChannel.open[0].hear({ type: 'taking', state: 'abc' });
		FakeChannel.open[0].hear({ type: 'left', state: 'abc' });
		expect(await left).toBe(false);

		const opener = { postMessage: vi.fn(), closed: false };
		page(opener);
		const closed = wake();
		FakeChannel.open.at(-1)!.hear({ type: 'taking', state: 'abc' });
		opener.closed = true;
		await vi.advanceTimersByTimeAsync(500);
		expect(await closed).toBe(false);

		page(null);
		const late = wake();
		FakeChannel.open.at(-1)!.hear({ type: 'taking', state: 'abc' });
		await vi.advanceTimersByTimeAsync(30_000);
		expect(await late).toBe(false);
	});

	it('gives up after 1.5 s on a tab that says nothing, or only answers late, as an older one does', async () => {
		page(null);
		const woken = wake();
		const [channel] = FakeChannel.open;
		/* A page going says `left` only after `taking`: alone it is not an answer. */
		channel.hear({ type: 'left', state: 'abc' });
		await vi.advanceTimersByTimeAsync(1_500);
		expect(await woken).toBe(false);
		channel.hear({ type: 'ack', state: 'abc' });
	});

	it('stops waiting as its own page goes', async () => {
		page(null);
		const leaving = new AbortController();
		const woken = wake(vi.fn(), leaving.signal);
		FakeChannel.open[0].hear({ type: 'taking', state: 'abc' });
		leaving.abort();
		expect(await woken).toBe(false);
	});
});

describe('sayLeft', () => {
	it('tells the sign-ins it was taking for that it goes, on the channel', () => {
		page(null);
		sayLeft(['abc', 'def']);
		const [channel] = FakeChannel.open;
		expect(channel.said).toEqual([
			{ type: 'left', state: 'abc' },
			{ type: 'left', state: 'def' }
		]);
		expect(channel.closed).toBe(true);
	});
});

describe('listenForSignIn', () => {
	it('acts on what it hears and answers the sign-in that sent it, naming its state', () => {
		const window = page(null);
		const popup = { postMessage: vi.fn() };
		const onAction = vi.fn((_action: unknown, reply: () => void) => reply());
		const stop = listenForSignIn({
			accepts: (state) => state === 'abc',
			ownPopup: () => popup as unknown as Window,
			onAction
		});
		const [channel] = FakeChannel.open;

		channel.hear({ type: 'ready', state: 'abc' });
		expect(onAction).toHaveBeenLastCalledWith({ kind: 'take', state: 'abc' }, expect.any(Function));
		expect(channel.said).toEqual([{ type: 'ack', state: 'abc' }]);

		const tokens = { wsToken: 'ws', privateToken: 'private' };
		window.message({ type: 'tokens', tokens }, popup);
		expect(onAction).toHaveBeenLastCalledWith({ kind: 'tokens', tokens }, expect.any(Function));
		expect(popup.postMessage).toHaveBeenLastCalledWith({ type: 'ack', state: undefined }, ORIGIN);

		window.message({ type: 'tokens', tokens, state: 'abc' }, popup);
		expect(popup.postMessage).toHaveBeenLastCalledWith({ type: 'ack', state: 'abc' }, ORIGIN);

		window.message({ type: 'tokens', tokens }, { postMessage: vi.fn() });
		expect(onAction).toHaveBeenLastCalledWith({ kind: 'ignore' }, expect.any(Function));

		const heard = onAction.mock.calls.length;
		window.message({ type: 'ready', state: 'abc' }, popup, 'https://evil.example');
		expect(onAction).toHaveBeenCalledTimes(heard);

		stop();
		expect(channel.closed).toBe(true);
		window.message({ type: 'ready', state: 'abc' }, popup);
		expect(onAction).toHaveBeenCalledTimes(heard);
	});

	it('answers `taking` at once where asked, by the same paths as its answer', () => {
		const window = page(null);
		const popup = { postMessage: vi.fn() };
		const stop = listenForSignIn({
			accepts: (state) => state === 'abc',
			ownPopup: () => popup as unknown as Window,
			onAction: (action, reply) => {
				if (action.kind === 'take') reply('taking');
			}
		});
		const [channel] = FakeChannel.open;
		channel.hear({ type: 'ready', state: 'abc' });
		expect(channel.said).toEqual([{ type: 'taking', state: 'abc' }]);
		window.message({ type: 'ready', state: 'abc' }, popup);
		expect(popup.postMessage).toHaveBeenLastCalledWith({ type: 'taking', state: 'abc' }, ORIGIN);
		stop();
	});

	it('still answers a sign-in once it stopped listening, as the tokens are read after', () => {
		page(null);
		let answer = () => {};
		const stop = listenForSignIn({
			accepts: (state) => state === 'abc',
			ownPopup: () => null,
			onAction: (_action, reply) => (answer = reply)
		});
		const [channel] = FakeChannel.open;
		channel.hear({ type: 'ready', state: 'abc' });
		stop();

		answer();
		const late = FakeChannel.open.at(-1)!;
		expect(late).not.toBe(channel);
		expect(late.said).toEqual([{ type: 'ack', state: 'abc' }]);
		expect(late.closed).toBe(true);
	});
});

describe('the tokens handed to the opener', () => {
	it('close a sign-in opened with a state once the opener takes them', async () => {
		/* The sign-in and the tab that opened it, each posting to the other as browsers do: later. */
		const tokens = { wsToken: 'ws', privateToken: 'private' };
		const popup = {
			postMessage: (data: unknown) => queueMicrotask(() => window.message(data, opener))
		};
		const opener = {
			closed: false,
			postMessage: (data: unknown) => queueMicrotask(() => window.message(data, popup))
		};
		const window = page(opener);
		const taken = vi.fn();
		const stop = listenForSignIn({
			accepts: (state) => state === 'abc',
			ownPopup: () => popup as unknown as Window,
			onAction: (action, reply) => {
				if (action.kind !== 'tokens') return;
				taken(action.tokens);
				reply();
			}
		});

		/* The state expired, or another sign-in under it used it: nothing could be sealed. */
		const outcome = finishSignIn(
			tokens,
			{ state: 'abc', returnPath: null, sameTab: false },
			{
				leave: async () => false,
				acknowledged: async () => false,
				toOpener: (sealed, state, ms) =>
					deliverToOpener(
						{ type: 'tokens', tokens: sealed, ...(state ? { state } : {}) },
						(message) => message.type === 'ack' && acknowledges('abc', message),
						{ timeoutMs: ms, openerOnly: true }
					)
			}
		);
		await vi.advanceTimersByTimeAsync(1_500);
		expect(await outcome).toEqual({ kind: 'close' });
		expect(taken).toHaveBeenCalledWith(tokens);
		stop();
	});
});

describe('onReturnToTab', () => {
	it('calls back on focus, on becoming visible, and from the back-forward cache', () => {
		page(null);
		const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
		vi.stubGlobal('document', doc);
		const back = vi.fn();
		const stop = onReturnToTab(back);

		window.dispatchEvent(new Event('focus'));
		doc.dispatchEvent(new Event('visibilitychange'));
		const shown = Object.assign(new Event('pageshow'), { persisted: true });
		window.dispatchEvent(shown);
		expect(back.mock.calls).toEqual([[false], [false], [true]]);

		doc.visibilityState = 'hidden';
		doc.dispatchEvent(new Event('visibilitychange'));
		stop();
		window.dispatchEvent(new Event('focus'));
		expect(back).toHaveBeenCalledTimes(3);
	});
});
