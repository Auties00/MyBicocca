/*
 * Whether a service is up, asked after it refused something (serviceHealth.ts over health.ts): one
 * request for all callers and tabs, never an old "up", and never a cached answer. Every answer here is
 * made up; nothing leaves this test.
 */
import { createRelay } from '@mybicocca/relay';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NetworkError } from '#lib/api/errors.ts';
import { askHealth, HEALTH_TIMEOUT_MS, type Health } from '#lib/api/health.ts';
import { memoryLocks, memoryStorage, resetMemoryStorage } from '#lib/testing/memoryStorage.ts';

vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	...(await import('#lib/testing/memoryStorage.ts')).memoryIdb()
}));

/** The module as another tab has it: its own memory, the storage and the locks shared. */
async function tab() {
	vi.resetModules();
	return import('./serviceHealth.ts');
}

function service(...answers: Array<Health | Error>) {
	const health = vi.fn(async () => {
		await new Promise((done) => setTimeout(done, 5));
		const answer = answers.length > 1 ? answers.shift()! : answers[0];
		if (answer instanceof Error) throw answer;
		return { health: answer, age: 0 };
	});
	return { health };
}

beforeEach(() => {
	resetMemoryStorage();
	Object.defineProperty(navigator, 'locks', { value: memoryLocks(), configurable: true });
});
afterEach(() => {
	Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
	vi.unstubAllGlobals();
});

describe('the health of a service that refused something', () => {
	it('is asked once for all callers and tabs of the same moment', async () => {
		const transport = service('up');
		const [one, two] = [await tab(), await tab()];
		const now = () => 1_000;
		const answers = await Promise.all([
			one.serviceHealth('esse3', transport, 1_000, now),
			one.serviceHealth('esse3', transport, 1_000, now),
			two.serviceHealth('esse3', transport, 1_000, now)
		]);
		expect(answers).toEqual(['up', 'up', 'up']);
		expect(transport.health).toHaveBeenCalledTimes(1);
	});

	it('takes no "up" asked before the refusal, however fresh', async () => {
		const transport = service('up', 'down');
		const { serviceHealth } = await tab();
		expect(await serviceHealth('esse3', transport, 1_000, () => 1_000)).toBe('up');
		expect(await serviceHealth('esse3', transport, 2_000, () => 2_000)).toBe('down');
		expect(transport.health).toHaveBeenCalledTimes(2);
	});

	it('asks again for a refusal that came while an earlier check was under way', async () => {
		let now = 1_000;
		const transport = service('up', 'down');
		const { serviceHealth } = await tab();
		const earlier = serviceHealth('moodle', transport, 1_000, () => now);
		await vi.waitFor(() => expect(transport.health).toHaveBeenCalledTimes(1));
		now = 1_500;
		expect(await serviceHealth('moodle', transport, 1_500, () => now)).toBe('down');
		expect(await earlier).toBe('up');
	});

	it('leaves a service found down alone for five minutes, in every tab', async () => {
		const transport = service('down', 'up');
		expect(await (await tab()).serviceHealth('esse3', transport, 0, () => 0)).toBe('down');
		const other = await tab();
		expect(await other.serviceHealth('esse3', transport, 200_000, () => 299_999)).toBe('down');
		expect(transport.health).toHaveBeenCalledTimes(1);
		expect(await other.serviceHealth('esse3', transport, 200_000, () => 300_000)).toBe('up');
	});

	it('keeps the two services apart, and an answer of a clock since set back counts for nothing', async () => {
		const transport = service('down', 'up', 'up');
		const { serviceHealth } = await tab();
		expect(await serviceHealth('esse3', transport, 9_000, () => 9_000)).toBe('down');
		expect(await serviceHealth('moodle', transport, 9_000, () => 9_000)).toBe('up');
		expect(await serviceHealth('esse3', transport, 1_000, () => 1_000)).toBe('up');
	});

	it('never takes an "up" of before the refusal, though the clock was set back meanwhile', async () => {
		let now = 10_000;
		const transport = {
			health: async () => {
				now = 5_000;
				return { health: 'up' as const, age: 0 };
			}
		};
		const { serviceHealth } = await tab();
		// Refused at 10 s; asked, by the clock set back, at 5 s.
		expect(await serviceHealth('esse3', { health: transport.health }, 10_000, () => now)).toBe(
			'up'
		);
		expect(await serviceHealth('esse3', transport, 10_000, () => now)).toBe('unknown');
	});

	it('says nothing of the service, and keeps nothing, when this device reaches nothing', async () => {
		const transport = service(new NetworkError('x', { offline: true }), 'up');
		const { serviceHealth } = await tab();
		await expect(serviceHealth('esse3', transport, 0, () => 0)).rejects.toBeInstanceOf(
			NetworkError
		);
		expect(memoryStorage().stores.meta.size).toBe(0);
		expect(await serviceHealth('esse3', transport, 0, () => 0)).toBe('up');
	});

	it('works all the same where the storage keeps nothing', async () => {
		const failing = () => new Error('Internal error');
		memoryStorage().fail = { 'get:meta': failing, 'put:meta': failing };
		const { serviceHealth } = await tab();
		expect(await serviceHealth('esse3', service('up'), 0, () => 0)).toBe('up');
	});
});

/** This device reaching the relay, and the relay the made-up services, each at its own time. */
function relayed(upstream: (url: URL) => Response | Promise<Response>, now = () => 0) {
	const asked: URL[] = [];
	const relay = createRelay({
		now,
		fetch: async (input) => {
			const url = new URL(String(input));
			asked.push(url);
			return upstream(url);
		}
	});
	const sent: Array<{ url: string; init: RequestInit }> = [];
	vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
		sent.push({ url: input, init });
		return relay(new Request(new URL(input, 'https://mybicocca.example'), init));
	});
	return { asked, sent };
}

const moodleSays = (maintenanceenabled: number) =>
	Response.json([
		{ error: false, data: { maintenanceenabled, enablewebservices: 1, enablemobilewebservice: 1 } }
	]);

describe("the relay's answer shared with others", () => {
	it('is not "up" for a refusal that came after it: asked again once it ran out', async () => {
		let now = 100_000;
		let maintenance = 0;
		const { asked } = relayed(
			() => moodleSays(maintenance),
			() => now
		);
		const { serviceHealth } = await tab();
		const transport = { health: askHealth };
		// Another student asks; E-Learning goes down; 6 s later it refuses this one's key.
		expect(await askHealth('moodle')).toEqual({ health: 'up', age: 0 });
		maintenance = 1;
		now += 6_000;
		expect(await serviceHealth('moodle', transport, now, () => now)).toBe('unknown');
		expect(asked).toHaveLength(1);
		const refusedAt = now;
		now += 9_000;
		expect(await serviceHealth('moodle', transport, refusedAt, () => now)).toBe('down');
		expect(asked).toHaveLength(2);
	});

	it('is "down" for one that came after it, as it is', async () => {
		let now = 100_000;
		const { asked } = relayed(
			() => moodleSays(1),
			() => now
		);
		await askHealth('moodle');
		now += 6_000;
		const { serviceHealth } = await tab();
		expect(await serviceHealth('moodle', { health: askHealth }, now, () => now)).toBe('down');
		expect(asked).toHaveLength(1);
	});
});

describe.each(['esse3', 'moodle'] as const)('what is not said of %s', (service) => {
	const unknown = { health: 'unknown', age: 0 };

	it.each<[string, () => Response]>([
		['a Wi-Fi sign-in page', () => new Response('<h1>Wi-Fi</h1>')],
		['a Wi-Fi that answers for the relay', () => Response.json([])],
		...['host_not_allowed', 'cross_site', 'too_many_requests'].map(
			(code): [string, () => Response] => [
				`the relay's own ${code}`,
				() => Response.json({}, { status: 403, headers: { 'x-relay-error': code } })
			]
		)
	])('%s', async (_name, answer) => {
		vi.stubGlobal('fetch', async () => answer());
		expect(await askHealth(service)).toEqual(unknown);
	});

	it('no answer in 8 seconds, with all there is in them', async () => {
		vi.stubGlobal('fetch', (_input: string, { signal }: RequestInit) => {
			return new Promise((_resolve, reject) =>
				signal!.addEventListener('abort', () => reject(signal!.reason as Error))
			);
		});
		const started = performance.now();
		expect(await askHealth(service)).toEqual(unknown);
		expect(performance.now() - started).toBeLessThan(HEALTH_TIMEOUT_MS + 500);
	}, 10_000);

	it('no connection: thrown, not answered', async () => {
		vi.stubGlobal('fetch', async () => {
			throw new TypeError('Failed to fetch');
		});
		await expect(askHealth(service)).rejects.toBeInstanceOf(NetworkError);
	});
});

describe('asking Esse3', () => {
	const says = async (answer: () => Response) => {
		relayed(answer);
		return (await askHealth('esse3')).health;
	};

	it('sends one public request, without an account, that no cache may answer', async () => {
		// An answer that says it may be kept: the check asks again all the same.
		const { sent, asked } = relayed(() =>
			Response.json([], { headers: { 'cache-control': 'max-age=3600' } })
		);
		expect(await askHealth('esse3')).toEqual({ health: 'up', age: 0 });
		await askHealth('esse3');
		expect(asked.map(String)).toEqual(
			Array(2).fill(
				'https://s3w.si.unimib.it/e3rest/api/offerta-service-v1/offerte?start=0&limit=1'
			)
		);
		for (const { init } of sent) {
			expect(new Headers(init.headers).has('authorization')).toBe(false);
			expect(init).toMatchObject({ cache: 'no-store', credentials: 'omit' });
		}
	});

	it('is down on a server failure, asked once, on a page instead of the list, or unreachable', async () => {
		const { asked } = relayed(() => new Response('x', { status: 503 }));
		expect((await askHealth('esse3')).health).toBe('down');
		expect(asked).toHaveLength(1);
		expect(await says(() => new Response('<h1>Manutenzione</h1>'))).toBe('down');
		expect(
			await says(() => {
				throw new TypeError('no route');
			})
		).toBe('down');
		expect(
			await says(() => {
				throw new DOMException('x', 'TimeoutError');
			})
		).toBe('down');
	});

	it('cannot tell where Esse3 refuses the check itself', async () => {
		for (const status of [401, 403, 404, 429]) {
			expect(await says(() => Response.json({}, { status }))).toBe('unknown');
		}
		expect(await says(() => new Response(null, { status: 302, headers: { location: '/x' } }))).toBe(
			'unknown'
		);
	});
});

describe('asking E-Learning', () => {
	it('sends the relay nothing but the question', async () => {
		const { sent } = relayed(() => moodleSays(1));
		expect(await askHealth('moodle')).toEqual({ health: 'down', age: 0 });
		expect(sent).toHaveLength(1);
		expect(sent[0].url).toBe('/relay/x/moodle-health');
		expect(sent[0].init).toMatchObject({ method: 'POST', cache: 'no-store', credentials: 'omit' });
		expect(sent[0].init.body).toBeUndefined();
		expect(sent[0].init.headers).toBeUndefined();
	});
});
