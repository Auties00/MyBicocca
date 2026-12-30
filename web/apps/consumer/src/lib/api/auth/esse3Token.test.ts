import { afterEach, describe, expect, it, vi } from 'vitest';
import { NetworkError, ReauthRequiredError, ServiceDownError, wasUnsent } from '../errors.ts';
import type { Health } from '../health.ts';
import {
	basic,
	CredentialsRefusedError,
	Esse3Token,
	mintEsse3Jwt,
	withEsse3Auth,
	type Esse3Jwt,
	type Esse3TokenOptions
} from './esse3Token.ts';
import type { Refusal } from './refusal.ts';

const credentials = { username: 'm.rossi99@campus.unimib.it', password: 'pàss' };

function jwt(serial: number): string {
	const claims = btoa(JSON.stringify({ iat: 1000, exp: 1300, n: serial }));
	return `h.${claims.replace(/=+$/, '')}.s`;
}

const health = async (): Promise<Health> => 'up';

/** A fake Esse3 that mints numbered tokens and answers other calls when the token is current. */
function esse3() {
	let serial = 0;
	let current: string | undefined;
	const mints: string[] = [];
	const send: typeof fetch = async (input, init = {}) => {
		const authorization = new Headers(init.headers).get('authorization') ?? '';
		if (String(input).endsWith('/login/jwt/new')) {
			const scheme = authorization.split(' ')[0];
			mints.push(scheme);
			if (scheme === 'Basic' && authorization !== basic(credentials)) {
				return Response.json({ retCode: -1, retErrMsg: 'Credenziali non valide' }, { status: 401 });
			}
			if (scheme === 'Bearer' && authorization !== `Bearer ${current}`) {
				return new Response(null, { status: 401 });
			}
			current = jwt(++serial);
			return Response.json({ jwt: current });
		}
		return new Response(authorization === `Bearer ${current}` ? 'ok' : null, {
			status: authorization === `Bearer ${current}` ? 200 : 401
		});
	};
	return {
		send,
		mints,
		revoke: () => {
			current = undefined;
		}
	};
}

describe('Esse3Token', () => {
	it('mints with the password once, then rolls the token with itself', async () => {
		const server = esse3();
		let now = 0;
		const token = new Esse3Token({
			send: server.send,
			credentials: async () => credentials,
			health,
			now: () => now
		});
		expect(await token.authorization()).toBe(`Bearer ${jwt(1)}`);
		now = 200_000;
		expect(await token.authorization()).toBe(`Bearer ${jwt(1)}`);
		now = 250_000;
		expect(await token.authorization()).toBe(`Bearer ${jwt(2)}`);
		expect(server.mints).toEqual(['Basic', 'Bearer']);
	});

	it('falls back to the password once the token lapsed', async () => {
		const server = esse3();
		let now = 0;
		const token = new Esse3Token({
			send: server.send,
			credentials: async () => credentials,
			health,
			now: () => now
		});
		await token.authorization();
		now = 400_000;
		expect(await token.authorization()).toBe(`Bearer ${jwt(2)}`);
		expect(server.mints).toEqual(['Basic', 'Basic']);
	});

	it('mints once for concurrent callers', async () => {
		const server = esse3();
		const token = new Esse3Token({
			send: server.send,
			credentials: async () => credentials,
			health
		});
		const headers = await Promise.all([
			token.authorization(),
			token.authorization(),
			token.authorization()
		]);
		expect(new Set(headers).size).toBe(1);
		expect(server.mints).toEqual(['Basic']);
	});

	it('adopts a fresh token another tab stored', async () => {
		const server = esse3();
		const shared: Esse3Jwt = { jwt: 'other-tab', expiresAt: 300_000 };
		const token = new Esse3Token({
			send: server.send,
			credentials: async () => credentials,
			health,
			store: { read: async () => shared, write: async () => {} },
			now: () => 0
		});
		expect(await token.authorization()).toBe('Bearer other-tab');
		expect(server.mints).toEqual([]);
	});

	it('traces the mints it makes, not a token another tab stored', async () => {
		const server = esse3();
		let stored: Esse3Jwt | undefined;
		const traced: string[] = [];
		const options = {
			send: server.send,
			credentials: async () => credentials,
			health,
			store: { read: async () => stored, write: async (token: Esse3Jwt) => void (stored = token) },
			trace: <T>(run: () => Promise<T>) => {
				traced.push('mint');
				return run();
			},
			now: () => 0
		};
		await new Esse3Token(options).authorization();
		expect(traced).toEqual(['mint']);
		await new Esse3Token(options).authorization();
		expect(traced).toEqual(['mint']);
		expect(server.mints).toEqual(['Basic']);
	});

	it('throws once signed out, and asks nobody', async () => {
		const server = esse3();
		const onReauthRequired = vi.fn();
		const token = new Esse3Token({
			send: server.send,
			credentials: async () => undefined,
			health,
			onReauthRequired
		});
		await expect(token.authorization()).rejects.toBeInstanceOf(ReauthRequiredError);
		expect(server.mints).toEqual([]);
		expect(onReauthRequired).not.toHaveBeenCalled();
	});
});

const REFUSED_401 = () =>
	Response.json({ retCode: -1, retErrMsg: 'Credenziali non valide' }, { status: 401 });
const REFUSED_403 = () =>
	Response.json(
		{
			retCode: 1003,
			retErrMsg: 'Errore sulla login: credenziali (user_id e/o password) non valide'
		},
		{ status: 403 }
	);
const MINTED = () => Response.json({ jwt: jwt(1) });

const opened: Esse3Token[][] = [];
afterEach(() => {
	for (const token of opened.splice(0).flat()) token.stop();
	vi.useRealTimers();
});

/**
 * One account's saved password as every tab and start sees it: `tab()` opens a token over it. `answers`
 * are what Esse3 says to it, in order, the last for good; `up` what the health check says.
 */
function account(...answers: Array<() => Response | Promise<Response>>) {
	const state = {
		now: 1_000_000,
		up: 'up' as Health | Error,
		password: 'saved',
		refusal: undefined as Refusal | undefined,
		holds: true,
		/** Whether the storage takes nothing more. */
		full: false
	};
	const sent: string[] = [];
	const asked: number[] = [];
	const onReauthRequired = vi.fn();
	let tail: Promise<unknown> = Promise.resolve();
	const made: Esse3Token[] = [];
	const tab = (options: Partial<Esse3TokenOptions> = {}) => {
		const token = new Esse3Token({
			send: async (_input, init = {}) => {
				sent.push(new Headers(init.headers).get('authorization') ?? '');
				const answer = answers.length > 1 ? answers.shift()! : answers[0];
				return answer();
			},
			credentials: async () => ({ username: 'u', password: state.password }),
			refusals: {
				read: async () => state.refusal,
				write: async (password, refusal) => {
					if (state.full) throw new DOMException('full', 'QuotaExceededError');
					if (password === state.password) state.refusal = refusal;
				}
			},
			health: async (refusedAt) => {
				asked.push(refusedAt);
				if (state.up instanceof Error) throw state.up;
				return state.up;
			},
			// One tab at a time, as Web Locks have it.
			lock: (run) => {
				const mine = tail.then(() => run(() => state.holds));
				tail = mine.catch(() => undefined);
				return mine;
			},
			onReauthRequired,
			now: () => state.now,
			...options
		});
		made.push(token);
		return token;
	};
	/** A minute after the first refusal, which is taken by whoever asks next. */
	const minuteLater = async () => {
		await expect(tab().authorization()).rejects.toBeInstanceOf(ServiceDownError);
		state.now += 60_000;
	};
	opened.push(...[made]);
	return { state, sent, asked, onReauthRequired, tab, minuteLater };
}

describe('a saved password Esse3 refuses', () => {
	it.each([
		['a 401', REFUSED_401],
		['the 403 that names the credentials', REFUSED_403]
	])(
		'is sent once more, a minute later and Esse3 up, then never again: %s',
		async (_name, refused) => {
			const { state, sent, asked, onReauthRequired, tab } = account(refused);
			const token = tab();
			await expect(token.authorization()).rejects.toBeInstanceOf(ServiceDownError);
			state.now += 59_999;
			await expect(token.authorization()).rejects.toBeInstanceOf(ServiceDownError);
			expect(sent).toHaveLength(1);
			expect(asked).toEqual([]);
			expect(onReauthRequired).not.toHaveBeenCalled();
			state.now += 1;
			await expect(token.authorization()).rejects.toBeInstanceOf(ReauthRequiredError);
			expect(sent).toHaveLength(2);
			expect(asked).toEqual([1_000_000]);
			expect(state.refusal).toEqual({ at: 1_000_000, tries: 2, ended: true });
			// The same tab, others, and starts days later.
			state.now += 5 * 86_400_000;
			for (const other of [token, tab(), tab()]) {
				await expect(other.authorization()).rejects.toBeInstanceOf(ReauthRequiredError);
			}
			expect(sent).toHaveLength(2);
		}
	);

	it('is sent the second time though nothing asks for a token any more, in one tab of two', async () => {
		vi.useFakeTimers();
		const { state, sent, onReauthRequired, tab } = account(REFUSED_401);
		const [one, two] = [tab(), tab()];
		await expect(one.authorization()).rejects.toBeInstanceOf(ServiceDownError);
		await expect(two.authorization()).rejects.toBeInstanceOf(ServiceDownError);
		await vi.advanceTimersByTimeAsync(59_999);
		expect(sent).toHaveLength(1);
		state.now += 60_000;
		await vi.advanceTimersByTimeAsync(1);
		expect(sent).toHaveLength(2);
		// Each tab says so to its student.
		expect(onReauthRequired).toHaveBeenCalledTimes(2);
	});

	it('is left to the token that took over', async () => {
		vi.useFakeTimers();
		const { state, sent, tab } = account(REFUSED_401);
		const token = tab();
		await expect(token.authorization()).rejects.toBeInstanceOf(ServiceDownError);
		token.stop();
		state.now += 60_000;
		await vi.advanceTimersByTimeAsync(120_000);
		expect(sent).toHaveLength(1);
	});

	it('asks nobody when the second time goes through, and starts from none the next time', async () => {
		const { state, sent, onReauthRequired, tab, minuteLater } = account(REFUSED_401, MINTED);
		await minuteLater();
		expect(await tab().authorization()).toBe(`Bearer ${jwt(1)}`);
		expect(sent).toHaveLength(2);
		expect(state.refusal).toBeUndefined();
		expect(onReauthRequired).not.toHaveBeenCalled();
	});

	it('waits for Esse3 while it is down, however often it is asked, then is sent once more', async () => {
		const { state, sent, onReauthRequired, tab } = account(REFUSED_401);
		state.up = 'down';
		for (let i = 0; i < 5; i++) {
			await expect(tab().authorization()).rejects.toBeInstanceOf(ServiceDownError);
			state.now += 3_600_000;
		}
		expect(sent).toHaveLength(1);
		expect(state.refusal).toEqual({ at: 1_000_000, tries: 1 });
		state.up = 'up';
		await expect(tab().authorization()).rejects.toBeInstanceOf(ReauthRequiredError);
		expect(sent).toHaveLength(2);
		expect(onReauthRequired).toHaveBeenCalledTimes(1);
	});

	it('is sent once more after 15 minutes where nobody can tell whether Esse3 is up', async () => {
		const { state, sent, tab } = account(REFUSED_401);
		state.up = 'unknown';
		await expect(tab().authorization()).rejects.toBeInstanceOf(ServiceDownError);
		state.now += 15 * 60_000 - 1;
		await expect(tab().authorization()).rejects.toBeInstanceOf(ServiceDownError);
		expect(sent).toHaveLength(1);
		state.now += 1;
		await expect(tab().authorization()).rejects.toBeInstanceOf(ReauthRequiredError);
		expect(sent).toHaveLength(2);
	});

	it('settles nothing while this device is offline', async () => {
		const { state, sent, onReauthRequired, tab, minuteLater } = account(REFUSED_401);
		await minuteLater();
		state.up = new NetworkError('x', { offline: true });
		await expect(tab().authorization()).rejects.toBeInstanceOf(NetworkError);
		expect(sent).toHaveLength(1);
		expect(state.refusal).toEqual({ at: 1_000_000, tries: 1 });
		expect(onReauthRequired).not.toHaveBeenCalled();
	});

	it('is sent twice in all by two tabs at once', async () => {
		const { state, sent, asked, tab } = account(REFUSED_401);
		const both = () => Promise.allSettled([tab().authorization(), tab().authorization()]);
		await both();
		expect(sent).toHaveLength(1);
		state.now += 60_000;
		const results = await both();
		expect(results.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
		expect(sent).toHaveLength(2);
		expect(asked).toHaveLength(1);
		expect(state.refusal?.ended).toBe(true);
	});

	it('counts the second time before it is sent: a tab closed on the way sends no third', async () => {
		let closed!: () => void;
		const reached = new Promise<void>((resolve) => (closed = resolve));
		const { state, sent, tab, minuteLater } = account(REFUSED_401, () => {
			closed();
			return new Promise<Response>(() => undefined);
		});
		await minuteLater();
		// Its lock went with the tab, so the next one waits for none.
		void tab({ lock: (run) => run(() => true) }).authorization();
		await reached;
		expect(sent).toHaveLength(2);
		expect(state.refusal).toEqual({ at: 1_000_000, tries: 2 });
		const next = tab({ lock: (run) => run(() => true) });
		await expect(next.authorization()).rejects.toBeInstanceOf(ReauthRequiredError);
		expect(sent).toHaveLength(2);
		expect(state.refusal?.ended).toBe(true);
	});

	it('is not sent beside another tab, without the lock', async () => {
		const { state, sent, tab } = account(REFUSED_401);
		state.refusal = { at: 1_000_000, tries: 1 };
		state.holds = false;
		await expect(tab().authorization()).rejects.toBeInstanceOf(ServiceDownError);
		expect(sent).toHaveLength(0);
	});

	it('is not sent once the page was left during the check', async () => {
		const { state, sent, tab, minuteLater } = account(REFUSED_401);
		await minuteLater();
		const token = tab({
			health: async () => {
				state.holds = false;
				return 'up';
			}
		});
		await expect(token.authorization()).rejects.toBeInstanceOf(ServiceDownError);
		expect(sent).toHaveLength(1);
		expect(state.refusal).toEqual({ at: 1_000_000, tries: 1 });
	});

	it('keeps the count when Esse3 fails the second time, so there is no third', async () => {
		const { state, sent, tab, minuteLater } = account(
			REFUSED_401,
			() => new Response('x', { status: 503 })
		);
		await minuteLater();
		await expect(tab().authorization()).rejects.toMatchObject({ status: 503 });
		expect(state.refusal).toEqual({ at: 1_000_000, tries: 2 });
		// Down still: nobody is asked for what an outage did.
		state.up = 'down';
		await expect(tab().authorization()).rejects.toBeInstanceOf(ServiceDownError);
		state.up = 'up';
		await expect(tab().authorization()).rejects.toBeInstanceOf(ReauthRequiredError);
		expect(sent).toHaveLength(2);
	});

	it('marks nothing on a password typed meanwhile', async () => {
		const { state, sent, tab, minuteLater } = account(REFUSED_401);
		await minuteLater();
		const token = tab({
			health: async () => {
				state.password = 'typed';
				state.refusal = undefined;
				return 'up';
			}
		});
		await expect(token.authorization()).rejects.toBeDefined();
		expect(state.refusal).toBeUndefined();
		expect(sent.every((one) => one === basic({ username: 'u', password: 'saved' }))).toBe(true);
	});
});

describe('a refusal the storage does not take', () => {
	it('is known to this tab: the password goes out twice at most, then the student is asked', async () => {
		const { state, sent, onReauthRequired, tab } = account(REFUSED_403);
		state.full = true;
		const token = tab();
		for (let i = 0; i < 6; i++) {
			await expect(token.authorization()).rejects.toBeInstanceOf(ServiceDownError);
		}
		expect(sent).toHaveLength(1);
		state.now += 60_000;
		for (let i = 0; i < 6; i++) {
			await expect(token.authorization()).rejects.toBeInstanceOf(ReauthRequiredError);
		}
		expect(sent).toHaveLength(2);
		expect(onReauthRequired).toHaveBeenCalled();
		// It takes it again: the other tabs know from then on.
		state.full = false;
		await expect(token.authorization()).rejects.toBeInstanceOf(ReauthRequiredError);
		expect(state.refusal).toEqual({ at: 1_000_000, tries: 2, ended: true });
		await expect(tab().authorization()).rejects.toBeInstanceOf(ReauthRequiredError);
		expect(sent).toHaveLength(2);
	});

	it('is known though the storage could not be read right after it', async () => {
		let reads = 0;
		let kept: Refusal | undefined;
		const send = vi.fn(async () => REFUSED_403());
		const token = new Esse3Token({
			send,
			credentials: async () => ({ username: 'student', password: 'made-up' }),
			health: async () => 'up',
			refusals: {
				read: async () => {
					if (++reads % 2 === 0) throw new Error('made up');
					return kept;
				},
				write: async (_password, refusal) => void (kept = refusal)
			}
		});
		for (let i = 0; i < 5; i++) await expect(token.authorization()).rejects.toThrow();
		expect(send).toHaveBeenCalledOnce();
		token.stop();
	});

	it('is over though that could not be kept, once the password worked', async () => {
		const { state, sent, onReauthRequired, tab, minuteLater } = account(REFUSED_401, () => {
			state.full = true;
			return MINTED();
		});
		await minuteLater();
		const token = tab();
		expect(await token.authorization()).toBe(`Bearer ${jwt(1)}`);
		expect(state.refusal).toMatchObject({ tries: 2 });
		// The token lapses: the password is as good as before, and so it is kept now.
		state.now += 400_000;
		state.full = false;
		expect(await token.authorization()).toBe(`Bearer ${jwt(1)}`);
		expect(state.refusal).toBeUndefined();
		expect(sent).toHaveLength(3);
		expect(onReauthRequired).not.toHaveBeenCalled();
	});

	it('gives way to what another tab learned since, and to another password', async () => {
		const { state, sent, tab, minuteLater } = account(
			REFUSED_401,
			() => {
				state.full = true;
				return MINTED();
			},
			REFUSED_401,
			MINTED
		);
		await minuteLater();
		const token = tab();
		await token.authorization();
		state.now += 400_000;
		state.refusal = { at: state.now, tries: 2, ended: true };
		await expect(token.authorization()).rejects.toBeInstanceOf(ReauthRequiredError);
		expect(sent).toHaveLength(2);
		state.refusal = undefined;
		await expect(token.authorization()).rejects.toBeInstanceOf(ServiceDownError);
		state.password = 'typed';
		expect(await token.authorization()).toBe(`Bearer ${jwt(1)}`);
		expect(sent.at(-1)).toBe(basic({ username: 'u', password: 'typed' }));
	});

	it('leaves a token that works to this tab when the storage does not take that either', async () => {
		const { tab } = account(MINTED);
		const write = vi.fn().mockRejectedValue(new DOMException('full', 'QuotaExceededError'));
		const token = tab({ store: { read: async () => undefined, write } });
		expect(await token.authorization()).toBe(`Bearer ${jwt(1)}`);
		expect(write).toHaveBeenCalledOnce();
	});
});

describe('what refuses no password', () => {
	it.each([
		['a server failure that names the credentials', 500, { retErrMsg: 'Credenziali errate' }],
		['a server that is down', 503, {}],
		['a 403 about something else', 403, { retErrMsg: 'Accesso negato' }],
		['too many requests', 429, {}]
	])('%s: nothing is counted, nobody asked', async (_name, status, body) => {
		const { state, onReauthRequired, tab } = account(() => Response.json(body, { status }));
		await expect(tab().authorization()).rejects.toMatchObject({ name: 'Esse3Error', status });
		expect(state.refusal).toBeUndefined();
		expect(onReauthRequired).not.toHaveBeenCalled();
	});

	it.each([
		['a maintenance page', () => new Response('<h1>Manutenzione</h1>')],
		['an answer without a token', () => Response.json({ user: {} })],
		['another address', () => new Response(null, { status: 302 })]
	])('%s: Esse3 is unavailable', async (_name, answer) => {
		const { state, onReauthRequired, tab } = account(answer);
		await expect(tab().authorization()).rejects.toBeInstanceOf(ServiceDownError);
		expect(state.refusal).toBeUndefined();
		expect(onReauthRequired).not.toHaveBeenCalled();
	});

	it('sends no password where only the token could not be renewed for want of Esse3', async () => {
		const { state, sent, tab } = account(MINTED, () => new Response(null, { status: 503 }));
		const token = tab();
		await token.authorization();
		state.now += 250_000;
		await expect(token.authorization()).rejects.toMatchObject({ status: 503 });
		expect(sent.map((one) => one.split(' ')[0])).toEqual(['Basic', 'Bearer']);
	});
});

describe('a typed password', () => {
	it('is sent once, wherever it goes, and to no other address', async () => {
		const send = vi.fn<typeof fetch>(async () => REFUSED_403());
		await expect(mintEsse3Jwt(send, credentials)).rejects.toBeInstanceOf(CredentialsRefusedError);
		expect(send).toHaveBeenCalledTimes(1);
		expect(send.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
	});
});

describe('withEsse3Auth', () => {
	it('re-mints once on a 401 and retries the request', async () => {
		const server = esse3();
		const token = new Esse3Token({
			send: server.send,
			credentials: async () => credentials,
			health
		});
		const send = withEsse3Auth(server.send, token);
		expect(await (await send('https://s3w.si.unimib.it/e3rest/api/x')).text()).toBe('ok');
		server.revoke();
		const response = await send('https://s3w.si.unimib.it/e3rest/api/x');
		expect(response.status).toBe(200);
		expect(server.mints).toEqual(['Basic', 'Basic']);
	});

	it('tells a request that never left, for want of a token, from one that got no answer', async () => {
		const server = esse3();
		const down = new Response(null, { status: 503 });
		let [minting, asking] = [false, true];
		const failing: typeof fetch = async (input, init) => {
			const works = String(input).endsWith('/login/jwt/new') ? minting : asking;
			if (!works && init?.method === 'POST') throw new NetworkError('gone');
			return works ? server.send(input, init) : down;
		};
		const token = new Esse3Token({ send: failing, credentials: async () => credentials, health });
		const send = withEsse3Auth(failing, token);
		const book = () =>
			send('https://s3w.si.unimib.it/e3rest/api/x', { method: 'POST' }).catch(
				(error: unknown) => error
			);
		const first = await book();
		expect(first).toMatchObject({ name: 'Esse3Error', status: 503 });
		expect(wasUnsent(first)).toBe(true);
		// Refused with the token it had, and no other to be had: not done either.
		minting = true;
		expect(await book()).toMatchObject({ status: 200 });
		server.revoke();
		minting = false;
		expect(wasUnsent(await book())).toBe(true);
		[minting, asking] = [true, false];
		const lost = await book();
		expect(lost).toBeInstanceOf(NetworkError);
		expect(wasUnsent(lost)).toBe(false);
	});

	it('renews once for one token, however many requests it had refused', async () => {
		const server = esse3();
		const token = new Esse3Token({
			send: server.send,
			credentials: async () => credentials,
			health
		});
		await token.authorization();
		server.revoke();
		// Five requests left with the revoked token, answered one after the other.
		const slow: typeof fetch = async (input, init) => {
			const delay = Number(new URL(String(input)).searchParams.get('d') ?? 0);
			const answer = await server.send(input, init);
			await new Promise((done) => setTimeout(done, delay));
			return answer;
		};
		const send = withEsse3Auth(slow, token);
		const answers = await Promise.all(
			[0, 40, 80, 120, 160].map((d) => send(`https://s3w.si.unimib.it/e3rest/api/x?d=${d}`))
		);
		expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200, 200, 200]);
		expect(server.mints).toEqual(['Basic', 'Basic']);
	});

	it('sends the password no more for what refuses the student, not the token', async () => {
		const server = esse3();
		const token = new Esse3Token({
			send: server.send,
			credentials: async () => credentials,
			health
		});
		const refusing: typeof fetch = async (input, init) =>
			String(input).endsWith('/forbidden')
				? new Response(null, { status: 401 })
				: server.send(input, init);
		const send = withEsse3Auth(refusing, token);
		for (let k = 0; k < 10; k++) {
			expect((await send('https://s3w.si.unimib.it/e3rest/api/forbidden')).status).toBe(401);
		}
		// The first token, and the one minted when the address refused it: no more.
		expect(server.mints).toEqual(['Basic', 'Basic']);
		// Elsewhere the token works, and a token refused there is still renewed.
		expect((await send('https://s3w.si.unimib.it/e3rest/api/x')).status).toBe(200);
		server.revoke();
		expect((await send('https://s3w.si.unimib.it/e3rest/api/x')).status).toBe(200);
		expect(server.mints).toEqual(['Basic', 'Basic', 'Basic']);
	});

	it('a reading refused does not keep a booking to the same address from renewing', async () => {
		const server = esse3();
		const token = new Esse3Token({
			send: server.send,
			credentials: async () => credentials,
			health
		});
		const address = 'https://s3w.si.unimib.it/e3rest/api/slot';
		const readsRefused: typeof fetch = async (input, init = {}) =>
			String(input) === address && (init.method ?? 'GET') === 'GET'
				? new Response(null, { status: 401 })
				: server.send(input, init);
		const send = withEsse3Auth(readsRefused, token);
		expect((await send(address)).status).toBe(401);
		server.revoke();
		expect((await send(address, { method: 'POST' })).status).toBe(200);
		expect(server.mints).toEqual(['Basic', 'Basic', 'Basic']);
	});
});

describe('basic', () => {
	it('encodes the credentials as UTF-8', () => {
		expect(basic({ username: 'a', password: 'è' })).toBe('Basic YTrDqA==');
	});
});
