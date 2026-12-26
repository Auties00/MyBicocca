import { describe, expect, it, vi } from 'vitest';
import { createRelay } from './handler.ts';
import {
	AUTOLOGIN_PATH,
	decodeSetCookies,
	MOODLE_HEALTH_PATH,
	RelayHeader,
	TELEMETRY_PATH
} from './protocol.ts';

type Upstream = (url: URL, init: RequestInit) => Response | Promise<Response>;

function relayWith(upstream: Upstream, now = () => 0) {
	const calls: Array<{ url: URL; init: RequestInit }> = [];
	const fetch = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
		const url = new URL(input instanceof Request ? input.url : String(input));
		calls.push({ url, init });
		return upstream(url, init);
	});
	return { handle: createRelay({ fetch, now }), calls };
}

function request(path: string, init: RequestInit = {}): Request {
	return new Request(`http://localhost:5173${path}`, init);
}

describe('relay', () => {
	it('forwards allowed headers and tunneled ones, and drops the rest', async () => {
		const { handle, calls } = relayWith(() => new Response('ok'));
		await handle(
			request('/relay/gestioneorari.didattica.unimib.it/portaleplanningAPI/api/servizi/2', {
				headers: {
					accept: 'application/json',
					'x-cliente': '2',
					'x-relay-h-cookie': 'jwt_public=t; entry-filters={}',
					'x-relay-h-origin': 'https://gestioneorari.didattica.unimib.it',
					'x-forwarded-for': '10.0.0.1',
					'x-custom': 'nope',
					'user-agent': 'Browser/1'
				}
			})
		);
		const sent = new Headers(calls[0].init.headers);
		expect(sent.get('cookie')).toBe('jwt_public=t; entry-filters={}');
		expect(sent.get('origin')).toBe('https://gestioneorari.didattica.unimib.it');
		expect(sent.get('x-cliente')).toBe('2');
		expect(sent.get('user-agent')).toBe('Browser/1');
		expect(sent.has('x-forwarded-for')).toBe(false);
		expect(sent.has('x-custom')).toBe(false);
		expect(calls[0].init.redirect).toBe('manual');
	});

	it("hands back Esse3's count of the requests left, and no header it doesn't know", async () => {
		const { handle } = relayWith(
			() =>
				new Response('[]', {
					headers: { xratelimitremaining: '41', xratelimitreset: '17', 'x-powered-by': 'x' }
				})
		);
		const response = await handle(
			request('/relay/s3w.si.unimib.it/e3rest/api/logistica-service-v1/logistica')
		);
		expect(response.headers.get('xratelimitremaining')).toBe('41');
		expect(response.headers.get('xratelimitreset')).toBe('17');
		expect(response.headers.has('x-powered-by')).toBe(false);
	});

	it('refuses a tunneled header the host may not receive', async () => {
		const { handle, calls } = relayWith(() => new Response('ok'));
		const response = await handle(
			request('/relay/s3w.si.unimib.it/e3rest/api/login', {
				headers: { 'x-relay-h-origin': 'https://evil.example' }
			})
		);
		expect(response.status).toBe(400);
		expect(response.headers.get(RelayHeader.error)).toBe('header_not_allowed');
		expect(calls).toHaveLength(0);
	});

	it('envelopes a redirect as a 200 with its status and absolute location', async () => {
		const { handle } = relayWith(
			() =>
				new Response(null, {
					status: 302,
					headers: [
						['location', '/course/info.php?id=42'],
						['set-cookie', 'MoodleSession=x; Path=/']
					]
				})
		);
		const response = await handle(
			request('/relay/elearning.unimib.it/mod/attendance/view.php?id=1')
		);
		expect(response.status).toBe(200);
		expect(response.headers.get(RelayHeader.status)).toBe('302');
		expect(response.headers.get(RelayHeader.location)).toBe(
			'https://elearning.unimib.it/course/info.php?id=42'
		);
		expect(decodeSetCookies(response.headers.get(RelayHeader.setCookie))).toEqual([
			'MoodleSession=x; Path=/'
		]);
	});

	it('hands back a non-http location untouched', async () => {
		const { handle } = relayWith(
			() => new Response(null, { status: 303, headers: { location: 'moodlemobile://token=YQ==' } })
		);
		const response = await handle(request('/relay/elearning.unimib.it/course/info.php?id=1'));
		expect(response.headers.get(RelayHeader.location)).toBe('moodlemobile://token=YQ==');
	});

	it('passes other statuses through, with the status header and no upstream cookies', async () => {
		const { handle } = relayWith(
			() =>
				new Response('{"retCode":-1}', {
					status: 401,
					headers: [
						['content-type', 'application/json'],
						['set-cookie', 'JSESSIONID=1; Path=/e3rest; Secure; HttpOnly'],
						['access-control-allow-origin', '*']
					]
				})
		);
		const response = await handle(request('/relay/s3w.si.unimib.it/e3rest/api/login'));
		expect(response.status).toBe(401);
		expect(response.headers.get(RelayHeader.status)).toBe('401');
		expect(response.headers.has('set-cookie')).toBe(false);
		expect(response.headers.has('access-control-allow-origin')).toBe(false);
		expect(decodeSetCookies(response.headers.get(RelayHeader.setCookie))).toEqual([
			'JSESSIONID=1; Path=/e3rest; Secure; HttpOnly'
		]);
		expect(await response.text()).toBe('{"retCode":-1}');
	});

	it('refuses routes outside the allowlist with a typed error', async () => {
		const { handle, calls } = relayWith(() => new Response('ok'));
		const response = await handle(
			request('/relay/elearning.unimib.it/webservice/rest/server.php', { method: 'POST' })
		);
		expect(response.status).toBe(403);
		expect(response.headers.get(RelayHeader.error)).toBe('path_not_allowed');
		expect(await response.json()).toMatchObject({ error: 'path_not_allowed' });
		expect(calls).toHaveLength(0);
	});

	it('refuses cross-site callers', async () => {
		const { handle } = relayWith(() => new Response('ok'));
		const response = await handle(
			request('/relay/s3w.si.unimib.it/e3rest/api/login', {
				headers: { 'sec-fetch-site': 'cross-site' }
			})
		);
		expect(response.headers.get(RelayHeader.error)).toBe('cross_site');
	});

	it('times out the wait for an answer, not the transfer of its body', async () => {
		vi.useFakeTimers();
		try {
			const path = '/relay/s3w.si.unimib.it/e3rest/api/login';
			// As fetch does: the signal rejects a pending answer, and errors the body of a given one.
			const silent = relayWith(
				(_, init) =>
					new Promise((_, reject) =>
						init.signal?.addEventListener('abort', () => reject(init.signal?.reason))
					)
			);
			const waiting = silent.handle(request(path));
			await vi.advanceTimersByTimeAsync(60_000);
			expect((await waiting).headers.get(RelayHeader.error)).toBe('upstream_timeout');

			let finish = () => {};
			const slow = relayWith((_, init) => {
				const body = new ReadableStream<Uint8Array>({
					start(controller) {
						init.signal?.addEventListener('abort', () => controller.error(init.signal?.reason));
						finish = () => {
							controller.enqueue(new TextEncoder().encode('late'));
							controller.close();
						};
					}
				});
				return new Response(body);
			});
			const answered = await slow.handle(request(path));
			await vi.advanceTimersByTimeAsync(120_000);
			finish();
			expect(await answered.text()).toBe('late');
		} finally {
			vi.useRealTimers();
		}
	});

	it('reports a timeout and an unreachable upstream apart', async () => {
		const timeout = relayWith(() => {
			throw new DOMException('timed out', 'TimeoutError');
		});
		const unreachable = relayWith(() => {
			throw new TypeError('fetch failed');
		});
		const path = '/relay/s3w.si.unimib.it/e3rest/api/login';
		expect((await timeout.handle(request(path))).headers.get(RelayHeader.error)).toBe(
			'upstream_timeout'
		);
		expect((await unreachable.handle(request(path))).headers.get(RelayHeader.error)).toBe(
			'upstream_unreachable'
		);
	});
});

describe('moodle autologin', () => {
	const body = JSON.stringify({ wstoken: 'a'.repeat(32), privatetoken: 'p1', userid: 7 });
	const post = () => request(AUTOLOGIN_PATH, { method: 'POST', body });

	function moodle(keyAnswer: object, landing = '/user/profile.php'): Upstream {
		return (url, init) => {
			if (url.pathname === '/webservice/rest/server.php') {
				expect(new Headers(init.headers).get('user-agent')).toBe('MoodleMobile 4.5.0');
				return Response.json(keyAnswer);
			}
			if (url.pathname === '/admin/tool/mobile/autologin.php') {
				return new Response(null, {
					status: 303,
					headers: [
						['location', `https://elearning.unimib.it${landing}`],
						['set-cookie', 'MoodleSession=fresh; path=/; secure; HttpOnly']
					]
				});
			}
			expect(new Headers(init.headers).get('cookie')).toBe('MoodleSession=fresh');
			return new Response('<html></html>');
		};
	}

	const key = {
		key: 'k',
		autologinurl: 'https://elearning.unimib.it/admin/tool/mobile/autologin.php'
	};

	it('asks for the key and spends it in one call', async () => {
		const { handle, calls } = relayWith(moodle(key));
		const response = await handle(post());
		expect(await response.json()).toEqual({ moodleSession: 'fresh' });
		expect(calls[1].url.searchParams.get('key')).toBe('k');
		expect(calls[1].url.searchParams.get('userid')).toBe('7');
	});

	it('reports a refused key and a login page landing as refusals', async () => {
		const refused = relayWith(moodle({ errorcode: 'invalidtoken', exception: 'x' }));
		const landed = relayWith(moodle(key, '/login/index.php'));
		const first = await refused.handle(post());
		const second = await landed.handle(post());
		expect(first.status).toBe(409);
		expect(await first.json()).toMatchObject({ moodleCode: 'invalidtoken' });
		expect(second.status).toBe(409);
	});

	it('allows one call per user every six minutes', async () => {
		let now = 0;
		const { handle } = relayWith(moodle(key), () => now);
		expect((await handle(post())).status).toBe(200);
		now = 5 * 60_000;
		const second = await handle(post());
		expect(second.status).toBe(429);
		expect(second.headers.get(RelayHeader.error)).toBe('autologin_too_soon');
		now = 6 * 60_000;
		expect((await handle(post())).status).toBe(200);
	});

	it('does not burn the six-minute lockout when a request fails transiently', async () => {
		let attempt = 0;
		const { handle } = relayWith((url, init) => {
			if (url.pathname === '/webservice/rest/server.php') {
				attempt++;
				if (attempt === 1) throw new TypeError('temporary failure');
				return Response.json(key);
			}
			return moodle(key)(url, init);
		});
		expect((await handle(post())).status).toBe(502);
		expect((await handle(post())).status).toBe(200);
	});

	it('maps Moodle lockout to too soon, and rejects malformed bodies', async () => {
		const locked = relayWith(moodle({ errorcode: 'autologinkeygenerationlockout' }));
		expect((await locked.handle(post())).status).toBe(429);
		const { handle } = relayWith(moodle(key));
		const bad = await handle(
			request(AUTOLOGIN_PATH, { method: 'POST', body: '{"wstoken":"x","userid":1}' })
		);
		expect(bad.headers.get(RelayHeader.error)).toBe('bad_request');
	});
});

describe('E-Learning health', () => {
	const config = { maintenanceenabled: 0, enablewebservices: 1, enablemobilewebservice: 1 };
	const answers = (data: object) => () => Response.json([{ error: false, data }]);
	const ask = (init: RequestInit = {}) => request(MOODLE_HEALTH_PATH, { method: 'POST', ...init });
	const health = async (upstream: Upstream) =>
		((await (await relayWith(upstream).handle(ask())).json()) as { health: string }).health;

	it('asks Moodle one fixed thing, whatever the caller sends', async () => {
		const { handle, calls } = relayWith(answers(config));
		const response = await handle(
			ask({
				body: JSON.stringify([{ index: 0, methodname: 'core_user_delete_users', args: { x: 1 } }]),
				headers: { authorization: 'Bearer x', 'x-relay-h-cookie': 'MoodleSession=x' }
			})
		);
		expect(await response.json()).toEqual({ health: 'up', age: 0 });
		expect(calls).toHaveLength(1);
		expect(calls[0].url.origin + calls[0].url.pathname).toBe(
			'https://elearning.unimib.it/lib/ajax/service-nologin.php'
		);
		expect(calls[0].init.body).toBe(
			JSON.stringify([{ index: 0, methodname: 'tool_mobile_get_public_config', args: {} }])
		);
		expect([...new Headers(calls[0].init.headers).keys()].sort()).toEqual([
			'accept',
			'content-type'
		]);
	});

	it('asks Moodle once in 15 seconds, for a whole campus behind one address', async () => {
		let now = 1_000;
		let maintenance = 0;
		const { handle, calls } = relayWith(
			async () => {
				await new Promise((done) => setTimeout(done, 30));
				return answers({ ...config, maintenanceenabled: maintenance })();
			},
			() => now
		);
		const rush = await Promise.all(
			Array.from({ length: 300 }, () =>
				handle(ask({ headers: { 'cf-connecting-ip': '192.0.2.1' } }))
			)
		);
		expect(new Set(rush.map(({ status }) => status))).toEqual(new Set([200]));
		for (const response of rush) expect(await response.json()).toEqual({ health: 'up', age: 0 });
		expect(calls).toHaveLength(1);
		maintenance = 1;
		now += 14_999;
		// Says how old it is: Moodle went down since.
		expect(await (await handle(ask())).json()).toEqual({ health: 'up', age: 14_999 });
		now += 1;
		expect(await (await handle(ask())).json()).toEqual({ health: 'down', age: 0 });
		expect(calls).toHaveLength(2);
	});

	it('waits no longer than Moodle may take for a caller that went away while asking', async () => {
		let now = 1_000;
		let first = true;
		const { handle, calls } = relayWith(
			() => {
				if (!first) return answers(config)();
				first = false;
				return new Promise<Response>(() => undefined);
			},
			() => now
		);
		void handle(ask());
		const second = handle(ask());
		await new Promise((done) => setTimeout(done, 30));
		expect(calls).toHaveLength(1);
		now += 6_000;
		expect(await (await second).json()).toEqual({ health: 'up', age: 0 });
		expect(calls).toHaveLength(2);
	});

	it('is kept by no browser and nothing on the way: a POST, never stored', async () => {
		const { handle, calls } = relayWith(answers(config));
		expect((await handle(ask())).headers.get('cache-control')).toBe('no-store');
		expect(calls[0].init.method).toBe('POST');
		expect((await handle(request(MOODLE_HEALTH_PATH))).status).toBe(405);
	});

	it('is down in maintenance, on a server failure, a page instead of an answer, or none at all', async () => {
		expect(await health(answers({ ...config, maintenanceenabled: 1 }))).toBe('down');
		expect(await health(answers({ ...config, enablemobilewebservice: 0 }))).toBe('down');
		expect(await health(() => new Response('<h1>x</h1>', { status: 503 }))).toBe('down');
		expect(await health(() => new Response('<h1>Manutenzione</h1>'))).toBe('down');
		expect(
			await health(() =>
				Response.json([{ error: true, exception: { errorcode: 'sitemaintenance' } }])
			)
		).toBe('down');
		expect(
			await health(() => {
				throw new TypeError('no route');
			})
		).toBe('down');
	});

	it('cannot tell where Moodle answers, but not this question', async () => {
		expect(await health(() => new Response('no', { status: 403 }))).toBe('unknown');
		expect(await health(() => new Response(null, { status: 302 }))).toBe('unknown');
		expect(
			await health(() =>
				Response.json([{ error: true, exception: { errorcode: 'servicenotavailable' } }])
			)
		).toBe('unknown');
	});

	it('is for the app alone', async () => {
		const { handle, calls } = relayWith(answers(config));
		const response = await handle(ask({ headers: { 'sec-fetch-site': 'cross-site' } }));
		expect(response.status).toBe(403);
		expect(calls).toHaveLength(0);
	});
});

describe('telemetry route', () => {
	const body = JSON.stringify({
		v: 1,
		id: '0123456789',
		platform: 'web',
		app: '1.4.0',
		entries: [{ type: 'event', name: 'screen_view', attributes: { screen: 'home' } }]
	});

	it("writes to the env's dataset, never going upstream", async () => {
		const { handle, calls } = relayWith(() => new Response('ok'));
		const writeDataPoint = vi.fn();
		const response = await handle(
			request(TELEMETRY_PATH, {
				method: 'POST',
				headers: { 'sec-fetch-site': 'same-origin' },
				body
			}),
			{ TELEMETRY: { writeDataPoint } }
		);
		expect(response.status).toBe(204);
		expect(writeDataPoint).toHaveBeenCalledOnce();
		expect(calls).toHaveLength(0);
	});

	it('answers without an env, as the Vite servers call it', async () => {
		const { handle } = relayWith(() => new Response('ok'));
		const response = await handle(request(TELEMETRY_PATH, { method: 'POST', body }));
		expect(response.status).toBe(204);
	});

	it('refuses cross-site callers before reading the batch', async () => {
		const { handle } = relayWith(() => new Response('ok'));
		const writeDataPoint = vi.fn();
		const response = await handle(
			request(TELEMETRY_PATH, {
				method: 'POST',
				headers: { 'sec-fetch-site': 'cross-site' },
				body
			}),
			{ TELEMETRY: { writeDataPoint } }
		);
		expect(response.status).toBe(403);
		expect(response.headers.get(RelayHeader.error)).toBe('cross_site');
		expect(writeDataPoint).not.toHaveBeenCalled();
	});
});
