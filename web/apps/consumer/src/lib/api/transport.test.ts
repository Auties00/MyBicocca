import { afterEach, describe, expect, it, vi } from 'vitest';
import { CookieJar } from './cookies.ts';
import { NetworkError, RelayError, wasUnsent } from './errors.ts';
import { createFetch } from './transport.ts';

interface Sent {
	url: string;
	method: string;
	headers: Headers;
	body: unknown;
}

/** A fake relay: answers by upstream URL, enveloping redirects and cookies as the real one does. */
function relay(
	answer: (
		url: URL,
		sent: Sent
	) => { status?: number; location?: string; cookies?: string[]; body?: string }
) {
	const sent: Sent[] = [];
	const fetch: typeof globalThis.fetch = async (input, init = {}) => {
		const path = String(input);
		const request: Sent = {
			url: path,
			method: init.method ?? 'GET',
			headers: new Headers(init.headers),
			body: init.body
		};
		sent.push(request);
		if (!path.startsWith('/relay/')) return new Response('direct');
		const upstream = new URL(`https://${path.slice('/relay/'.length)}`);
		const reply = answer(upstream, request);
		const headers = new Headers({ 'x-relay-status': String(reply.status ?? 200) });
		if (reply.location !== undefined) headers.set('x-relay-location', reply.location);
		if (reply.cookies !== undefined)
			headers.set('x-relay-set-cookie', JSON.stringify(reply.cookies));
		const redirect = reply.location !== undefined;
		return new Response(redirect ? null : (reply.body ?? ''), {
			status: redirect ? 200 : (reply.status ?? 200),
			headers
		});
	};
	return { fetch, sent };
}

describe('createFetch', () => {
	it('follows redirects through the relay, carrying the cookies they set', async () => {
		const { fetch, sent } = relay((url) => {
			if (url.pathname === '/auth/studente/HomePageStudente.do') {
				return {
					status: 302,
					location: 'https://idp-idm.unimib.it/idp/a',
					cookies: ['s3w=1; Path=/']
				};
			}
			if (url.pathname === '/idp/a') {
				return {
					status: 302,
					location: 'https://idp-idm.unimib.it/idp/b',
					cookies: ['idp=2; Path=/']
				};
			}
			return { body: 'login page' };
		});
		const jar = new CookieJar();
		const response = await createFetch({ fetch, jar })(
			'https://s3w.si.unimib.it/auth/studente/HomePageStudente.do'
		);
		expect(await response.text()).toBe('login page');
		expect(response.url).toBe('https://idp-idm.unimib.it/idp/b');
		expect(sent.map((request) => request.url)).toEqual([
			'/relay/s3w.si.unimib.it/auth/studente/HomePageStudente.do',
			'/relay/idp-idm.unimib.it/idp/a',
			'/relay/idp-idm.unimib.it/idp/b'
		]);
		expect(sent[2].headers.get('x-relay-h-cookie')).toBe('idp=2');
		expect(jar.get('s3w', new URL('https://s3w.si.unimib.it/'))).toBe('1');
	});

	it('turns a POST into a GET on 302 and 303, and keeps it on 307', async () => {
		const { fetch, sent } = relay((url) => {
			if (url.pathname === '/a') return { status: 302, location: '/b' };
			if (url.pathname === '/c') return { status: 307, location: '/d' };
			return { body: 'ok' };
		});
		const send = createFetch({ fetch });
		const form = {
			method: 'POST',
			body: 'x=1',
			headers: { 'content-type': 'application/x-www-form-urlencoded' }
		};
		await send('https://idp-idm.unimib.it/a', form);
		await send('https://idp-idm.unimib.it/c', form);
		expect(sent.map((request) => [request.method, request.body ?? null])).toEqual([
			['POST', 'x=1'],
			['GET', null],
			['POST', 'x=1'],
			['POST', 'x=1']
		]);
		expect(sent[1].headers.has('content-type')).toBe(false);
	});

	it('sends a token along within the host, and to no other', async () => {
		const { fetch, sent } = relay((url) => {
			if (url.pathname === '/e3rest/a') return { status: 302, location: '/e3rest/b' };
			if (url.pathname === '/e3rest/b') {
				return { status: 307, location: 'https://made-up.example/c' };
			}
			return { body: '' };
		});
		await createFetch({ fetch })('https://s3w.si.unimib.it/e3rest/a', {
			headers: { Authorization: 'Bearer made.up.token', Accept: 'application/json' }
		});
		expect(sent.map(({ url, headers }) => [url, headers.get('authorization')])).toEqual([
			['/relay/s3w.si.unimib.it/e3rest/a', 'Bearer made.up.token'],
			['/relay/s3w.si.unimib.it/e3rest/b', 'Bearer made.up.token'],
			['https://made-up.example/c', null]
		]);
		expect(sent[2].headers.get('accept')).toBe('application/json');
	});

	it("sends the library account's key to no other host", async () => {
		const { fetch, sent } = relay(() => ({
			status: 302,
			location: 'https://made-up.example/'
		}));
		await createFetch({ fetch })('https://api.affluences.com/app/v3/x', {
			headers: { 'user-identifier': 'made-up' }
		});
		expect(sent.map(({ headers }) => headers.get('user-identifier'))).toEqual(['made-up', null]);
	});

	it.each([307, 308])(
		'takes a body to no other host on %i, but returns the redirect',
		async (status) => {
			const location = 'https://oauth.bitx.com/v1/oauth/token';
			const { fetch, sent } = relay(() => ({ status, location }));
			const response = await createFetch({ fetch })(
				'https://unibicocca.compasscloud.it/api/auth/login',
				{ method: 'POST', body: 'password=made-up' }
			);
			expect(sent).toHaveLength(1);
			expect([response.status, response.headers.get('location')]).toEqual([status, location]);
		}
	);

	it('goes on to another host without the body on 302', async () => {
		const { fetch, sent } = relay((url) =>
			url.pathname === '/api/a'
				? { status: 302, location: 'https://s3w.si.unimib.it/e3rest/api/b' }
				: { body: 'ok' }
		);
		await createFetch({ fetch })('https://unibicocca.compasscloud.it/api/a', {
			method: 'POST',
			body: 'password=made-up'
		});
		expect(sent.map(({ method, body }) => [method, body])).toEqual([
			['POST', 'password=made-up'],
			['GET', undefined]
		]);
	});

	it('lets the browser follow a redirect of a file, but none of what a request sends', async () => {
		const redirects: unknown[] = [];
		const fetch: typeof globalThis.fetch = async (_, init) => {
			redirects.push(init?.redirect);
			return new Response('direct');
		};
		const send = createFetch({ fetch });
		await send('https://elearning.unimib.it/webservice/pluginfile.php/1/a.pdf?token=made-up');
		await send('https://elearning.unimib.it/webservice/rest/server.php', {
			method: 'POST',
			body: new URLSearchParams({ wstoken: 'made-up' })
		});
		expect(redirects).toEqual(['follow', 'error']);
	});

	it('returns a redirect to another scheme instead of following it', async () => {
		const { fetch } = relay(() => ({ status: 303, location: 'moodlemobile://token=YQ==' }));
		const response = await createFetch({ fetch })(
			'https://elearning.unimib.it/admin/tool/mobile/launch.php'
		);
		expect(response.status).toBe(303);
		expect(response.headers.get('location')).toBe('moodlemobile://token=YQ==');
	});

	it('returns redirects in manual mode', async () => {
		const { fetch, sent } = relay(() => ({
			status: 302,
			location: 'https://idp-idm.unimib.it/next'
		}));
		const response = await createFetch({ fetch })('https://idp-idm.unimib.it/idp/x', {
			method: 'POST',
			redirect: 'manual'
		});
		expect(response.status).toBe(302);
		expect(response.headers.get('location')).toBe('https://idp-idm.unimib.it/next');
		expect(sent).toHaveLength(1);
	});

	it('moves the headers browsers forbid into tunneled ones', async () => {
		const { fetch, sent } = relay(() => ({ body: '{}' }));
		await createFetch({ fetch })(
			'https://gestioneorari.didattica.unimib.it/portaleplanningAPI/api/aree/2',
			{
				headers: {
					Cookie: 'entry-filters={}',
					Origin: 'https://gestioneorari.didattica.unimib.it',
					'X-CLIENTE': '2'
				}
			}
		);
		const headers = sent[0].headers;
		expect(headers.get('x-relay-h-cookie')).toBe('entry-filters={}');
		expect(headers.get('x-relay-h-origin')).toBe('https://gestioneorari.didattica.unimib.it');
		expect(headers.has('cookie')).toBe(false);
		expect(headers.get('x-cliente')).toBe('2');
	});

	it('gives what may change something a key of its own, and a password, but nothing that only reads', async () => {
		const { fetch, sent } = relay(() => ({}));
		const send = createFetch({ fetch });
		const order = 'https://unibicocca.compasscloud.it/api/order';
		const post = { method: 'POST', body: 'x' };
		const password = { headers: { Authorization: 'Basic bWFkZTp1cA==' } };
		await send(order, post);
		await send(order, post);
		await send('https://s3w.si.unimib.it/e3rest/api/exam', { method: 'DELETE' });
		await send('https://s3w.si.unimib.it/e3rest/api/login/jwt/new', password);
		await send(order);
		const timetable = '/PortaleStudentiUnimib/grid_call.php';
		await send(`https://gestioneorari.didattica.unimib.it${timetable}`, post);
		await send('https://elearning.unimib.it/webservice/rest/server.php', post);
		const keys = sent.map(({ headers }) => headers.get('x-relay-once'));
		for (const key of keys.slice(0, 4)) expect(key).toMatch(/^[0-9a-f]{32}$/);
		expect(new Set(keys.slice(0, 4)).size).toBe(4);
		expect(keys.slice(4)).toEqual([null, null, null]);
	});

	it('sends direct hosts straight, without the forbidden headers', async () => {
		const { fetch, sent } = relay(() => ({}));
		const response = await createFetch({ fetch })(
			'https://reservation.affluences.com/api/myreservations',
			{
				headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' }
			}
		);
		expect(await response.text()).toBe('direct');
		expect(sent[0].url).toBe('https://reservation.affluences.com/api/myreservations');
		expect(sent[0].headers.has('user-agent')).toBe(false);
		expect(sent[0].headers.get('accept')).toBe('application/json');
	});

	it("counts a lane's requests apart from the host's own two in flight", async () => {
		let inFlight = 0;
		let most = 0;
		const slow: typeof fetch = async () => {
			most = Math.max(most, ++inFlight);
			await new Promise((resolve) => setTimeout(resolve, 5));
			inFlight--;
			return new Response('{}', { headers: { 'x-relay-status': '200' } });
		};
		const url = 'https://gestioneorari.didattica.unimib.it/PortaleStudentiUnimib/combo.php';
		const eight = (send: typeof fetch) => Promise.all(Array.from({ length: 8 }, () => send(url)));
		await eight(createFetch({ fetch: slow }));
		expect(most).toBe(2);
		most = 0;
		await eight(createFetch({ fetch: slow, lane: { name: 'test', limit: 6 } }));
		expect(most).toBe(6);
	});

	it('throws relay errors and connection failures as their own errors', async () => {
		const refused: typeof fetch = async () =>
			new Response('{"error":"path_not_allowed","message":"no"}', {
				status: 403,
				headers: { 'x-relay-error': 'path_not_allowed' }
			});
		const offline: typeof fetch = async () => {
			throw new TypeError('Failed to fetch');
		};
		await expect(
			createFetch({ fetch: refused })('https://s3w.si.unimib.it/x')
		).rejects.toMatchObject({
			name: RelayError.name,
			code: 'path_not_allowed'
		});
		await expect(
			createFetch({ fetch: offline })('https://s3w.si.unimib.it/x')
		).rejects.toBeInstanceOf(NetworkError);
	});

	describe('in a browser that says it is offline', () => {
		const url = 'https://s3w.si.unimib.it/x';
		const book = { method: 'POST', body: '{}' };
		const lost = async () => {
			throw new TypeError('Failed to fetch');
		};
		/** This app's own server answers, or no request gets through. */
		function own(answers: boolean) {
			const asked = vi.fn(answers ? async () => new Response() : lost);
			vi.stubGlobal('navigator', { onLine: false });
			vi.stubGlobal('fetch', asked);
			return asked;
		}
		afterEach(() => vi.unstubAllGlobals());

		it('sends what may change something once, where our own server answers', async () => {
			const asked = own(true);
			const { fetch, sent } = relay(() => ({ body: 'booked' }));
			expect(await (await createFetch({ fetch })(url, book)).text()).toBe('booked');
			expect(sent).toHaveLength(1);
			expect(asked.mock.calls).toEqual([
				['/_app/version.json', expect.objectContaining({ method: 'HEAD', cache: 'no-store' })]
			]);
		});

		it('sends nothing without a connection, and says so', async () => {
			own(false);
			const { fetch, sent } = relay(() => ({}));
			const error = await createFetch({ fetch })(url, book).catch((error: unknown) => error);
			expect(error).toMatchObject({ name: 'NetworkError', offline: true });
			expect(wasUnsent(error)).toBe(true);
			expect(sent).toEqual([]);
		});

		it('says nothing certain of one whose answer was lost', async () => {
			own(true);
			const error = await createFetch({ fetch: lost })(url, book).catch((error: unknown) => error);
			expect(error).toMatchObject({ name: 'NetworkError', offline: false });
			expect(wasUnsent(error)).toBe(false);
		});

		it('reads at once, and looks for the connection only where that fails', async () => {
			const asked = own(false);
			const { fetch, sent } = relay(() => ({}));
			await createFetch({ fetch })(url);
			expect(sent).toHaveLength(1);
			expect(asked).not.toHaveBeenCalled();
			await expect(createFetch({ fetch: lost })(url)).rejects.toMatchObject({ offline: true });
		});
	});

	it("stops a request when the transport's signal aborts", async () => {
		const hanging: typeof fetch = (_, init = {}) =>
			new Promise((_resolve, reject) => {
				init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
			});
		const controller = new AbortController();
		const request = createFetch({ fetch: hanging, signal: controller.signal })(
			'https://s3w.si.unimib.it/e3rest/api/login'
		);
		controller.abort(new DOMException('Sign-in took too long', 'TimeoutError'));
		await expect(request).rejects.toMatchObject({ name: 'TimeoutError' });
	});

	it('sends a GET once more after a server failure, but never a write or a password', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		try {
			let failures = 0;
			const { fetch, sent } = relay(() =>
				failures++ % 2 === 0 ? { status: 503, body: 'down' } : { body: 'ok' }
			);
			const send = createFetch({ fetch });
			const read = send('https://s3w.si.unimib.it/e3rest/api/libretto', {
				headers: { Authorization: 'Bearer jwt' }
			});
			await vi.advanceTimersByTimeAsync(1_000);
			const response = await read;
			expect([response.status, await response.text()]).toEqual([200, 'ok']);
			expect(sent).toHaveLength(2);

			failures = 0;
			const write = await send('https://s3w.si.unimib.it/e3rest/api/x', { method: 'POST' });
			failures = 0;
			const login = await send('https://s3w.si.unimib.it/e3rest/api/login/jwt/new', {
				headers: { Authorization: 'Basic bTpw' }
			});
			expect([write.status, login.status]).toEqual([503, 503]);
			expect(sent).toHaveLength(4);
		} finally {
			vi.useRealTimers();
		}
	});

	it("waits to send once more only while the caller's signal lets it, and then leaves it", async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		try {
			const { fetch } = relay(() => ({ status: 503, body: 'down' }));
			const send = createFetch({ fetch });
			const kept = new AbortController();
			const add = vi.spyOn(kept.signal, 'addEventListener');
			const remove = vi.spyOn(kept.signal, 'removeEventListener');
			const read = send('https://s3w.si.unimib.it/e3rest/api/libretto', { signal: kept.signal });
			await vi.advanceTimersByTimeAsync(1_000);
			expect((await read).status).toBe(503);
			const waits = (spy: typeof add) => spy.mock.calls.filter(([type]) => type === 'abort');
			expect(waits(add).length).toBeGreaterThan(0);
			expect(waits(remove)).toHaveLength(waits(add).length);

			const cancelled = new AbortController();
			const stopped = send('https://s3w.si.unimib.it/e3rest/api/libretto', {
				signal: cancelled.signal
			});
			const outcome = expect(stopped).rejects.toBe('left');
			await vi.advanceTimersByTimeAsync(10);
			cancelled.abort('left');
			await outcome;
		} finally {
			vi.useRealTimers();
		}
	});

	it('gives up after ten redirects', async () => {
		const { fetch } = relay(() => ({ status: 302, location: '/loop' }));
		await expect(createFetch({ fetch })('https://idp-idm.unimib.it/loop')).rejects.toBeInstanceOf(
			NetworkError
		);
	});
	it('holds Esse3 back once its quota is used up, until the count starts again', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
		try {
			let sent = 0;
			const fetch: typeof globalThis.fetch = async () => {
				const first = ++sent === 1;
				return new Response('{}', {
					headers: {
						'x-relay-status': '200',
						xratelimitremaining: first ? '0' : '59',
						xratelimitreset: first ? '3' : '60'
					}
				});
			};
			const send = createFetch({ fetch });
			await send('https://s3w.si.unimib.it/e3rest/api/a');
			const held = send('https://s3w.si.unimib.it/e3rest/api/b');
			await vi.advanceTimersByTimeAsync(2_900);
			expect(sent).toBe(1);
			await vi.advanceTimersByTimeAsync(500);
			expect((await held).status).toBe(200);
			expect(sent).toBe(2);
		} finally {
			vi.useRealTimers();
		}
	});
});
