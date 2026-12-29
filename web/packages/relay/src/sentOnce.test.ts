import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CfDurableObjectNamespace } from './browser/cfTypes.ts';
import { createRelay } from './handler.ts';
import { RelayHeader } from './protocol.ts';
import { SentOnce } from './sentOnce.ts';

const KEY = '0123456789abcdef0123456789abcdef';
const ORDER =
	'/relay/unibicocca.compasscloud.it/api/myrcazienda_v3/invio_prenotazione_self_take_away';

/** The keys as Cloudflare has them: an object per name, its storage kept when the object is not. */
function keys(slow: { claims?: number[]; fails?: boolean } = {}) {
	const kept = new Map<string, Map<string, unknown>>();
	const alarms = new Map<string, number>();
	const live = new Map<string, SentOnce>();
	const object = (name: string) => {
		const values = kept.get(name) ?? new Map<string, unknown>();
		kept.set(name, values);
		return new SentOnce({
			storage: {
				get: async (key) => values.get(key),
				put: async (key, value) => void values.set(key, value),
				setAlarm: async (at) => void alarms.set(name, at),
				deleteAll: async () => values.clear()
			}
		});
	};
	const namespace: CfDurableObjectNamespace = {
		idFromName: (name) => ({ toString: () => name }),
		get: (id) => ({
			async fetch() {
				if (slow.fails) throw new Error('made up');
				const name = String(id);
				if (!live.has(name)) live.set(name, object(name));
				const said = await live.get(name)!.fetch();
				const ms = slow.claims?.shift();
				if (ms) await new Promise((done) => setTimeout(done, ms));
				return said;
			}
		})
	};
	return { namespace, kept, alarms, live };
}

/** The relay with those keys; `arrived` counts what reached the service. */
function relayWith(once?: CfDurableObjectNamespace) {
	const arrived = vi.fn<(url: unknown, init?: RequestInit) => Promise<Response>>(
		async () => new Response('{}')
	);
	const handle = createRelay({ fetch: arrived as unknown as typeof fetch });
	const send = (key: string | null = KEY) =>
		handle(
			new Request(`https://app.test${ORDER}`, {
				method: 'POST',
				body: 'id_turno=1',
				headers: key === null ? {} : { [RelayHeader.once]: key }
			}),
			{ SENT_ONCE: once }
		);
	return { arrived, send };
}

const alreadySent = (response: Response) =>
	response.status === 409 && response.headers.get(RelayHeader.error) === 'already_sent';

afterEach(() => vi.useRealTimers());

describe('a request that must not be sent on twice', () => {
	it('goes on once, also when both arrive at the same moment, and says so to the repeat', async () => {
		const { arrived, send } = relayWith(keys().namespace);
		const both = await Promise.all([send(), send()]);
		expect(both.map(alreadySent).sort()).toEqual([false, true]);
		expect(alreadySent(await send())).toBe(true);
		expect(arrived).toHaveBeenCalledOnce();
		expect(alreadySent(await send('f'.repeat(32)))).toBe(false);
	});

	it('is known after the object was put away, for ten minutes, and nothing else is kept of it', async () => {
		vi.useFakeTimers({ now: 1_000_000 });
		const once = keys();
		const { arrived, send } = relayWith(once.namespace);
		await send();
		once.live.clear();
		expect(alreadySent(await send())).toBe(true);
		expect([...once.kept]).toEqual([[KEY, new Map([['taken', true]])]]);
		expect(once.alarms.get(KEY)).toBe(1_000_000 + 600_000);
		await once.live.get(KEY)!.alarm();
		expect(once.kept.get(KEY)!.size).toBe(0);
		expect(arrived).toHaveBeenCalledOnce();
	});

	it('goes on once where the keys are slow to answer both', async () => {
		vi.useFakeTimers();
		const { arrived, send } = relayWith(keys({ claims: [4_000, 4_000] }).namespace);
		const first = send();
		await vi.advanceTimersByTimeAsync(200);
		const repeat = send();
		await vi.advanceTimersByTimeAsync(5_000);
		expect([alreadySent(await first), alreadySent(await repeat)]).toEqual([false, true]);
		expect(arrived).toHaveBeenCalledOnce();
	});

	it('goes on when its key is claimed late, and the repeat that comes meanwhile does not', async () => {
		vi.useFakeTimers();
		const { arrived, send } = relayWith(keys({ claims: [20_000] }).namespace);
		const first = send();
		await vi.advanceTimersByTimeAsync(500);
		expect(alreadySent(await send())).toBe(true);
		await vi.advanceTimersByTimeAsync(4_400);
		expect(arrived).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(100);
		expect((await first).status).toBe(200);
		// The late claim is answered after that: it changes nothing any more.
		await vi.advanceTimersByTimeAsync(30_000);
		expect(arrived).toHaveBeenCalledOnce();
	});

	it.each([
		['the keys fail', () => keys({ fails: true }).namespace, KEY],
		['there are none', () => undefined, KEY],
		['the app sends no key', () => keys().namespace, null],
		['it is no key of the app', () => keys().namespace, 'student@example.org']
	])('goes on where %s', async (_, once, key) => {
		const { arrived, send } = relayWith(once());
		expect([(await send(key)).status, (await send(key)).status]).toEqual([200, 200]);
		expect(arrived).toHaveBeenCalledTimes(2);
	});

	it('keeps its key from the service', async () => {
		const { arrived, send } = relayWith(keys().namespace);
		await send();
		expect(JSON.stringify([...new Headers(arrived.mock.calls[0]![1]!.headers)])).not.toContain(KEY);
	});
});
