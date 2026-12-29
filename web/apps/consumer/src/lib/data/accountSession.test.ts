import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTOLOGIN_COOLDOWN_MS, MoodleSessionRenewalError } from '#lib/api/auth/moodleAutologin.ts';
import type { Cookie } from '#lib/api/cookies.ts';
import { NetworkError, ReauthRequiredError, ServiceDownError } from '#lib/api/errors.ts';
import type { Transport } from '#lib/api/transport.ts';
import { telemetry } from '#lib/telemetry/index.ts';
import type { Account } from './account.ts';
import { AccountSession } from './accountSession.ts';
import { accountStore, type JarName, type Secrets, type SignInNeed } from './accountStore.ts';

function makeAccount(id = 'acct-1'): Account {
	return {
		id,
		username: 'm.rossi@campus.unimib.it',
		displayName: 'Mario Rossi',
		recordUserId: '100',
		personId: 200,
		fiscalCode: null,
		careers: [],
		learning: {
			userId: 77,
			username: 'm.rossi@campus.unimib.it',
			lang: 'it',
			isSiteAdmin: false,
			maxUploadBytes: 0,
			quotaBytes: 0
		},
		createdAt: 0,
		lastUsedAt: 0,
		lastSyncedAt: 0
	};
}

function moodleCookie(value: string): Cookie {
	return {
		name: 'MoodleSession',
		value,
		domain: 'elearning.unimib.it',
		hostOnly: true,
		path: '/',
		secure: true
	};
}

function kalvidresHtml(entryId: string | null): string {
	return entryId === null
		? '<html><body><form action="/login/index.php"></form></body></html>'
		: `<html><body><iframe src="https://kaf.unimib.it/entryid/${entryId}"></iframe></body></html>`;
}

describe('AccountSession moodleWeb autologin lifecycle', () => {
	let storedSecrets: Secrets;
	let storedJars: Record<JarName, Cookie[]>;

	beforeEach(() => {
		storedSecrets = { password: 'p', wsToken: 'a'.repeat(32), privateToken: 'priv_token_1' };
		storedJars = { moodleWeb: [] };

		vi.spyOn(accountStore, 'secrets').mockImplementation(async () => ({ ...storedSecrets }));
		vi.spyOn(accountStore, 'updateSecrets').mockImplementation(async (_id, update) => {
			storedSecrets = update(storedSecrets);
		});
		vi.spyOn(accountStore, 'jar').mockImplementation(async (_id, name) => [...storedJars[name]]);
		vi.spyOn(accountStore, 'saveJar').mockImplementation(async (_id, name, cookies) => {
			storedJars[name] = [...cookies];
		});
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	function createTransport(options: {
		autologin?: Transport['autologin'];
		onKalvidres: (cookie: string | undefined) => { html: string; setGuestCookie?: string };
	}): Transport {
		return {
			fetch: (opts = {}) => {
				const jar = opts.jar;
				return async (input) => {
					const url = new URL(input instanceof Request ? input.url : String(input));
					const sent = jar?.get('MoodleSession', url);
					const answer = options.onKalvidres(sent);
					if (answer.setGuestCookie !== undefined && jar) {
						jar.store([`MoodleSession=${answer.setGuestCookie}; Path=/; Secure`], url);
					}
					return new Response(answer.html, {
						status: 200,
						headers: { 'content-type': 'text/html' }
					});
				};
			},
			autologin: options.autologin ?? (async () => 'minted_session_1'),
			health: async () => ({ health: 'up', age: 0 })
		};
	}

	it('lazily mints MoodleSession via autologin before first view.php call and deduplicates concurrent callers', async () => {
		const seenCookies: Array<string | undefined> = [];
		const autologin = vi.fn(async () => {
			await new Promise((r) => setTimeout(r, 15));
			return 'minted_1';
		});
		const transport = createTransport({
			autologin,
			onKalvidres: (cookie) => {
				seenCookies.push(cookie);
				return { html: kalvidresHtml('1_entry123') };
			}
		});

		const session = await AccountSession.open({
			transport,
			account: () => makeAccount('acct-lazy'),
			onReauthRequired: vi.fn(),
			onLearning: vi.fn()
		});

		const [a, b] = await Promise.all([
			session.moodleWeb((web) => web.media.getKalturaPlayer(10).then((p) => p.entryId)),
			session.moodleWeb((web) => web.media.getKalturaPlayer(11).then((p) => p.entryId))
		]);

		expect(a).toBe('1_entry123');
		expect(b).toBe('1_entry123');
		expect(autologin).toHaveBeenCalledTimes(1);
		// Never bounced off view.php as a guest first.
		expect(seenCookies).toEqual(['minted_1', 'minted_1']);
	});

	it('ignores guest Set-Cookie headers on login redirects and renews in place via autologin', async () => {
		storedJars.moodleWeb = [moodleCookie('expired_session')];
		const autologin = vi.fn(async () => 'renewed_session');
		const transport = createTransport({
			autologin,
			onKalvidres: (cookie) => {
				if (cookie === 'renewed_session') return { html: kalvidresHtml('1_renewed') };
				// Simulates Moodle redirecting to /login/index.php and emitting a guest cookie.
				return { html: kalvidresHtml(null), setGuestCookie: 'guest_cookie_poison' };
			}
		});

		const session = await AccountSession.open({
			transport,
			account: () => makeAccount('acct-guest-ignore'),
			onReauthRequired: vi.fn(),
			onLearning: vi.fn()
		});

		const entryId = await session.moodleWeb((web) =>
			web.media.getKalturaPlayer(42).then((p) => p.entryId)
		);

		expect(entryId).toBe('1_renewed');
		expect(autologin).toHaveBeenCalledTimes(1);
		expect(storedJars.moodleWeb.map((c) => c.value)).toEqual(['renewed_session']);
	});

	it('deduplicates concurrent expiry renewals using monotonic version without SAML fallback', async () => {
		storedJars.moodleWeb = [moodleCookie('expired_1')];
		const autologin = vi.fn(async () => {
			await new Promise((r) => setTimeout(r, 15));
			return 'fresh_2';
		});
		const transport = createTransport({
			autologin,
			onKalvidres: (cookie) =>
				cookie === 'fresh_2' ? { html: kalvidresHtml('1_ok') } : { html: kalvidresHtml(null) }
		});

		const session = await AccountSession.open({
			transport,
			account: () => makeAccount('acct-dedup'),
			onReauthRequired: vi.fn(),
			onLearning: vi.fn()
		});

		const [first, second] = await Promise.all([
			session.moodleWeb((web) => web.media.getKalturaPlayer(1).then((p) => p.entryId)),
			session.moodleWeb((web) => web.media.getKalturaPlayer(2).then((p) => p.entryId))
		]);

		expect(first).toBe('1_ok');
		expect(second).toBe('1_ok');
		expect(autologin).toHaveBeenCalledTimes(1);
	});

	it('enforces the six-minute cooldown locally and allows renewal once it elapses', async () => {
		let now = 1_000_000;
		let mintCount = 0;
		const autologin = vi.fn(async () => `session_${++mintCount}`);
		const transport = createTransport({
			autologin,
			onKalvidres: (cookie) =>
				cookie === 'session_2'
					? { html: kalvidresHtml('1_after_cd') }
					: { html: kalvidresHtml(null) }
		});

		const session = await AccountSession.open({
			transport,
			account: () => makeAccount('acct-cooldown'),
			now: () => now,
			onReauthRequired: vi.fn(),
			onLearning: vi.fn()
		});

		// First call mints session_1 (arming cooldown), view.php returns null -> second mint blocked by cooldown.
		await expect(
			session.moodleWeb((web) => web.media.getKalturaPlayer(5).then((p) => p.entryId))
		).rejects.toMatchObject({ name: 'MoodleSessionRenewalError', kind: 'rate_limited' });
		expect(autologin).toHaveBeenCalledTimes(1);

		// Still inside 6 minutes -> rejected locally without calling relay.
		now += AUTOLOGIN_COOLDOWN_MS - 1_000;
		await expect(
			session.moodleWeb((web) => web.media.getKalturaPlayer(5).then((p) => p.entryId))
		).rejects.toMatchObject({ name: 'MoodleSessionRenewalError', kind: 'rate_limited' });
		expect(autologin).toHaveBeenCalledTimes(1);

		// After 6 minutes -> autologin runs again and succeeds.
		now += 1_000;
		const entryId = await session.moodleWeb((web) =>
			web.media.getKalturaPlayer(5).then((p) => p.entryId)
		);
		expect(entryId).toBe('1_after_cd');
		expect(autologin).toHaveBeenCalledTimes(2);
	});

	it('times each autologin as a session renewal, but not one the cooldown skips', async () => {
		const renewals: string[] = [];
		vi.spyOn(telemetry, 'start').mockImplementation((journey, attributes = {}) => ({
			journey,
			stop: (outcome) => void renewals.push(`${journey} ${attributes.service} ${outcome}`),
			fail: () => void renewals.push(`${journey} ${attributes.service} failed`)
		}));
		const now = 1_000_000;
		const transport = createTransport({
			autologin: async () => 'session_1',
			onKalvidres: () => ({ html: kalvidresHtml(null) })
		});
		const session = await AccountSession.open({
			transport,
			account: () => makeAccount('acct-timed'),
			now: () => now,
			onReauthRequired: vi.fn(),
			onLearning: vi.fn()
		});

		// The first mint is timed; the retry the cooldown refuses at once is not a renewal.
		await expect(
			session.moodleWeb((web) => web.media.getKalturaPlayer(5).then((p) => p.entryId))
		).rejects.toMatchObject({ kind: 'rate_limited' });
		expect(renewals).toEqual(['session_renew moodle_web ok']);
	});

	it('arms local cooldown on server rate_limited, and asks for a sign-in once the private token is refused', async () => {
		let now = 2_000_000;
		const reauthServices: SignInNeed[] = [];
		const autologin = vi.fn(async () => {
			throw new MoodleSessionRenewalError('rate_limited', 'Locked out', {
				retryAfterMs: AUTOLOGIN_COOLDOWN_MS
			});
		});
		const transport = createTransport({
			autologin,
			onKalvidres: () => ({ html: kalvidresHtml('1_x') })
		});

		const session = await AccountSession.open({
			transport,
			account: () => makeAccount('acct-errors'),
			now: () => now,
			onReauthRequired: (service) => reauthServices.push(service),
			onLearning: vi.fn()
		});

		await expect(
			session.moodleWeb((web) => web.media.getKalturaPlayer(1).then((p) => p.entryId))
		).rejects.toMatchObject({ kind: 'rate_limited' });
		// Cooldown is now armed locally; next call does not hit autologin again and does not demand reauth.
		await expect(
			session.moodleWeb((web) => web.media.getKalturaPlayer(1).then((p) => p.entryId))
		).rejects.toMatchObject({ kind: 'rate_limited' });
		expect(autologin).toHaveBeenCalledTimes(1);
		expect(reauthServices).toEqual([]);

		// Past the cooldown Moodle refuses the private token. As Moodle does, it counts the request before it
		// looks at the token: one that comes sooner than six minutes later is told only that.
		now += AUTOLOGIN_COOLDOWN_MS;
		let last = -Infinity;
		autologin.mockImplementation(async () => {
			if (now - last < AUTOLOGIN_COOLDOWN_MS) {
				throw new MoodleSessionRenewalError('rate_limited', 'Too soon', {
					retryAfterMs: AUTOLOGIN_COOLDOWN_MS
				});
			}
			last = now;
			throw new MoodleSessionRenewalError('invalid_token', 'Invalid private token', {
				moodleCode: 'invalidprivatetoken'
			});
		});
		const page = () =>
			session.moodleWeb((web) => web.media.getKalturaPlayer(1).then((p) => p.entryId));
		await expect(page()).rejects.toBeInstanceOf(ServiceDownError);
		now += AUTOLOGIN_COOLDOWN_MS - 1;
		await expect(page()).rejects.toMatchObject({ kind: 'rate_limited' });
		expect(autologin).toHaveBeenCalledTimes(2);
		expect(reauthServices).toEqual([]);
		expect(storedSecrets.pagesRefusal).toMatchObject({ tries: 1 });

		// Another device asked meanwhile: "too soon" is no refusal, and starts the six minutes again here.
		now += 1;
		last = now - 1;
		await expect(page()).rejects.toMatchObject({ kind: 'rate_limited' });
		now += AUTOLOGIN_COOLDOWN_MS - 1;
		await expect(page()).rejects.toMatchObject({ kind: 'rate_limited' });
		expect(autologin).toHaveBeenCalledTimes(3);
		expect(reauthServices).toEqual([]);
		expect(storedSecrets.pagesRefusal).toMatchObject({ tries: 1 });

		// Refused twice, up in between: only a sign-in gives another.
		now += 1;
		await expect(page()).rejects.toBeInstanceOf(ReauthRequiredError);
		expect(reauthServices).toEqual(['moodle']);
		expect(storedSecrets.pagesRefusal).toMatchObject({ tries: 2, ended: true });
		expect(autologin).toHaveBeenCalledTimes(4);
		// It is not sent again.
		now += AUTOLOGIN_COOLDOWN_MS;
		await expect(page()).rejects.toBeInstanceOf(ReauthRequiredError);
		expect(autologin).toHaveBeenCalledTimes(4);
	});

	it('keeps the six minutes through a reload and in every tab, a request left on the way too', async () => {
		let now = 1_000_000;
		let answer: () => Promise<string> = () => new Promise(() => undefined);
		const autologin = vi.fn(() => answer());
		const transport = createTransport({
			autologin,
			onKalvidres: () => ({ html: kalvidresHtml(null) })
		});
		/** Moodle's cookie is worth nothing any more: every page asks for another. */
		let visits = 0;
		const page = async () => {
			// Named apart, as each visit has its own requests; what is kept is the same account's.
			const id = `acct-visit-${++visits}`;
			storedJars.moodleWeb = [];
			const session = await AccountSession.open({
				transport,
				account: () => makeAccount(id),
				now: () => now,
				onReauthRequired: vi.fn(),
				onLearning: vi.fn()
			});
			return session.moodleWeb((web) => web.media.getKalturaPlayer(1).then((p) => p.entryId));
		};
		void page();
		await vi.waitFor(() => expect(autologin).toHaveBeenCalledTimes(1));
		now += AUTOLOGIN_COOLDOWN_MS - 1;
		await expect(page()).rejects.toMatchObject({ kind: 'rate_limited', retryAfterMs: 1 });
		expect(autologin).toHaveBeenCalledTimes(1);

		// One that found no connection counts for nothing.
		now += 1;
		answer = () => Promise.reject(new NetworkError('x', { offline: true }));
		await expect(page()).rejects.toBeInstanceOf(NetworkError);
		answer = async () => 'fresh';
		await page().catch(() => undefined);
		expect(autologin).toHaveBeenCalledTimes(3);
		await expect(page()).rejects.toMatchObject({ kind: 'rate_limited' });
		expect(autologin).toHaveBeenCalledTimes(3);
	});

	it('does not write MoodleSession to storage if the session was retired mid-renewal', async () => {
		let resolveAutologin!: (value: string) => void;
		const transport = createTransport({
			autologin: () =>
				new Promise<string>((resolve) => {
					resolveAutologin = resolve;
				}),
			onKalvidres: () => ({ html: kalvidresHtml('1_x') })
		});

		const session = await AccountSession.open({
			transport,
			account: () => makeAccount('acct-retired'),
			onReauthRequired: vi.fn(),
			onLearning: vi.fn()
		});

		const pending = session.moodleWeb((web) =>
			web.media.getKalturaPlayer(1).then((p) => p.entryId)
		);
		await new Promise((r) => setTimeout(r, 10));
		session.retire();
		resolveAutologin('should_not_persist');
		await pending;

		expect(storedJars.moodleWeb).toEqual([]);
	});
});
