import {
	MoodleError,
	MoodleTokenAuth,
	createMoodleApi,
	createMoodleWebApi,
	type MoodleApi,
	type MoodleWebApi
} from '@mybicocca/data-api/elearning';
import { createEsse3Api, type Esse3Api } from '@mybicocca/data-api/esse3';
import {
	Esse3Token,
	withEsse3Auth,
	type Esse3Credentials,
	type Esse3Jwt,
	type Unkept
} from '#lib/api/auth/esse3Token.ts';
import { MOODLE_URL } from '#lib/api/auth/moodleAuth.ts';
import { AUTOLOGIN_COOLDOWN_MS, MoodleSessionRenewalError } from '#lib/api/auth/moodleAutologin.ts';
import { mayTryAgain, type Kept, type Refusal } from '#lib/api/auth/refusal.ts';
import { deviceClients, type DeviceClients } from '#lib/api/clients.ts';
import { CookieJar, type Cookie } from '#lib/api/cookies.ts';
import { ReauthRequiredError, ServiceDownError } from '#lib/api/errors.ts';
import type { Transport } from '#lib/api/transport.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { telemetry, type Service as TelemetryService } from '#lib/telemetry/index.ts';
import { learningIdentity, type Account, type LearningIdentity } from './account.ts';
import { accountStore, type JarName, type Secrets, type SignInNeed } from './accountStore.ts';
import { silent } from './silent.ts';
import { RENEWAL_WAIT, singleFlight, withLock } from './locks.ts';
import { serviceHealth } from './serviceHealth.ts';

/**
 * What storage did not take of each account's refused password, for this page load: a session replaced by
 * another must not start the count again (esse3Token.ts).
 */
const unkept = new Map<string, Unkept>();

function unkeptOf(id: string): Unkept {
	let known = unkept.get(id);
	if (known === undefined) unkept.set(id, (known = {}));
	return known;
}

/**
 * The SDK clients of one account, signed in and renewed as needed. Pass an account's own
 * `AccountApi` to its queries; never reuse one account's clients for another.
 */
export interface AccountApi extends DeviceClients {
	/** Esse3 REST: every call carries the rolling JWT, re-minted on expiry and on a 401. */
	readonly esse3: Esse3Api;
	/**
	 * Runs Moodle web service calls with the account's mobile token and Moodle user. Once Moodle
	 * refuses the token, is up, and refuses it once more, the student is asked to sign in again.
	 */
	moodle<T>(
		call: (moodle: MoodleApi, auth: MoodleTokenAuth, user: LearningIdentity) => Promise<T>
	): Promise<T>;
	/**
	 * Runs Moodle page scrapes with an autologin-minted `MoodleSession`, minting lazily on first
	 * use. `call` returns null when the page shows the session expired (the login page, or no
	 * entry id): the session is renewed via mobile autologin and `call` runs once more; a second
	 * null is returned as is.
	 */
	moodleWeb<T>(call: (moodleWeb: MoodleWebApi) => Promise<T | null>): Promise<T | null>;
}

export interface AccountSessionOptions {
	transport: Transport;
	/** The account as stored now; it changes with career picks and refreshes. */
	account: () => Account;
	/** System clock in epoch milliseconds, for Moodle's six-minute autologin cooldown. */
	now?: () => number;
	/** Told when only the student can restore access to `service`. */
	onReauthRequired: (service: SignInNeed) => void;
	/** Told the Moodle identity a login found, for an account signed in without one. */
	onLearning: (learning: LearningIdentity) => void;
}

/**
 * What Moodle answers a key it doesn't take. An ended key is `accessexception` the first time and
 * `invalidtoken` from then on; `accessexception` is also a key that may not make this one call.
 */
const KEY_REFUSALS: ReadonlySet<string | undefined> = new Set([
	MoodleError.InvalidToken,
	MoodleError.AccessException
]);
/** How long what Moodle said of its key holds for every other call it refuses, in every tab. */
const KEY_CHECK_MS = 60_000;

const MOODLE_ORIGIN_URL = new URL(MOODLE_URL);
const MOODLE_HOST = MOODLE_ORIGIN_URL.hostname;

/** The {@link AccountApi} of one account. */
export class AccountSession implements AccountApi {
	readonly esse3: Esse3Api;
	readonly kaltura: DeviceClients['kaltura'];
	readonly easyStaff: DeviceClients['easyStaff'];
	readonly easyStaffWeeks: DeviceClients['easyStaffWeeks'];
	readonly planning: DeviceClients['planning'];
	readonly affluences: DeviceClients['affluences'];
	readonly compass: DeviceClients['compass'];
	readonly coffeecApp: DeviceClients['coffeecApp'];
	readonly moodleWebPublic: DeviceClients['moodleWebPublic'];
	readonly esse3Public: DeviceClients['esse3Public'];
	readonly esse3Pages: DeviceClients['esse3Pages'];

	readonly #options: AccountSessionOptions;
	readonly #id: string;
	readonly #now: () => number;
	readonly #jars: Record<JarName, CookieJar>;
	readonly #moodle = new Map<string, MoodleApi>();
	readonly #moodleWeb: MoodleWebApi;
	/** Monotonic counter bumped on every in-place `MoodleSession` rotation, to deduplicate concurrent renewals. */
	#moodleWebVersion = 0;
	/** Set once another session replaced this one, or the account signed out. */
	#retired = false;
	readonly #esse3Token: Esse3Token;

	private constructor(
		options: AccountSessionOptions,
		cookies: Record<JarName, Cookie[]>,
		esse3Jwt: Esse3Jwt | undefined
	) {
		this.#options = options;
		this.#now = options.now ?? Date.now;
		const id = options.account().id;
		this.#id = id;
		const persisted = (name: JarName): CookieJar => {
			const jar: CookieJar = new CookieJar(cookies[name], () => {
				// Not kept: the next visit asks for a new one.
				if (!this.#retired) accountStore.saveJar(id, name, jar.cookies()).catch(() => undefined);
			});
			return jar;
		};
		const jars = { moodleWeb: persisted('moodleWeb') };
		this.#jars = jars;
		const { transport } = options;
		const token = (this.#esse3Token = new Esse3Token(
			{
				send: transport.fetch({ jar: new CookieJar(), timeoutMs: 60_000 }),
				credentials: () => this.#credentials(),
				store: {
					read: async () => (await accountStore.secrets(id))?.esse3Jwt,
					write: async (jwt) => {
						if (this.#retired) return;
						// Good for this visit all the same where the storage gives no answer.
						await accountStore
							.updateSecrets(id, (current) => ({ ...current, esse3Jwt: jwt }))
							.catch((error: unknown) => {
								if (!silent(error)) throw error;
							});
					}
				},
				refusals: {
					read: async () => (await accountStore.secrets(id))?.esse3Refusal,
					write: (password, esse3Refusal) =>
						accountStore.updateSecrets(id, (current) =>
							current.password === password ? { ...current, esse3Refusal } : current
						)
				},
				unkept: unkeptOf(id),
				health: (refusedAt) => serviceHealth('esse3', transport, refusedAt, this.#now),
				lock: (run) => withLock(`auth:${id}:esse3`, run, RENEWAL_WAIT),
				now: this.#now,
				onReauthRequired: () => this.#reauthRequired('esse3'),
				trace: (run) => renewal('esse3', run)
			},
			esse3Jwt
		));
		this.esse3 = createEsse3Api({
			fetch: withEsse3Auth(transport.fetch({ jar: new CookieJar(), timeoutMs: 60_000 }), token)
		});
		// Read-only MoodleSession snapshot per request: server Set-Cookie headers from guest/login
		// redirects must never overwrite the active or concurrently renewed MoodleSession cookie.
		this.#moodleWeb = createMoodleWebApi({
			fetch: (input, init) => {
				const session = jars.moodleWeb.get('MoodleSession', MOODLE_ORIGIN_URL);
				const snapshot = new CookieJar(session === undefined ? [] : [moodleSessionCookie(session)]);
				return transport.fetch({ jar: snapshot, redirect: 'follow', timeoutMs: 30_000 })(
					input,
					init
				);
			}
		});
		const device = deviceClients(transport);
		this.kaltura = device.kaltura;
		this.easyStaff = device.easyStaff;
		this.easyStaffWeeks = device.easyStaffWeeks;
		this.planning = device.planning;
		this.affluences = device.affluences;
		this.compass = device.compass;
		this.coffeecApp = device.coffeecApp;
		this.moodleWebPublic = device.moodleWebPublic;
		this.esse3Public = device.esse3Public;
		this.esse3Pages = device.esse3Pages;
	}

	/** Opens the account's session from what the vault keeps. */
	static async open(options: AccountSessionOptions): Promise<AccountSession> {
		const id = options.account().id;
		const [secrets, moodleWeb] = await Promise.all([
			accountStore.secrets(id),
			accountStore.jar(id, 'moodleWeb')
		]);
		return new AccountSession(options, { moodleWeb }, secrets?.esse3Jwt);
	}

	/**
	 * Stops keeping what this session's requests still bring back (renewed tokens, cookies), once
	 * a new session replaced it or the account signed out: they would overwrite the new session's,
	 * or bring a wiped account back into the vault.
	 */
	retire(): void {
		this.#retired = true;
		this.#esse3Token.stop();
	}

	/** The student typed a password that works, or signs out: what was refused before is of no matter. */
	forgetRefusals(): void {
		unkept.delete(this.#id);
	}

	async moodle<T>(
		call: (moodle: MoodleApi, auth: MoodleTokenAuth, user: LearningIdentity) => Promise<T>
	): Promise<T> {
		const api = this.#moodleApi();
		const { wsToken, keyRefusal } = await this.#secrets('moodle');
		if (keyRefusal?.ended) throw this.#ended();
		try {
			const auth = new MoodleTokenAuth(wsToken);
			return await call(api, auth, await this.#learning(api, auth));
		} catch (error) {
			if (!(error instanceof MoodleError) || !KEY_REFUSALS.has(error.code)) throw error;
			const works = await this.#checkKey(wsToken, error.code === MoodleError.InvalidToken);
			// It works: it just may not do this.
			if (works && error.code === MoodleError.AccessException) throw error;
			throw new ServiceDownError('moodle', 'E-Learning refused its key, but not for good', {
				cause: error
			});
		}
	}

	/**
	 * Asks Moodle about the key it refused, in the smallest call there is, by the rule of refusal.ts:
	 * whether it works. Throws once it ended; otherwise nothing is settled. Asked once a minute at most,
	 * for every call, card and tab that finds it refused. `invalid`: Moodle just called it that.
	 */
	#checkKey(wsToken: string, invalid: boolean): Promise<boolean> {
		return singleFlight(`auth:${this.#id}:moodleKey`, async () => {
			const kept = await accountStore.secrets(this.#id);
			// The student signed in anew meanwhile.
			if (kept?.wsToken !== wsToken) return false;
			if (kept.keyRefusal?.ended) throw this.#ended();
			const age = kept.keyChecked === undefined ? -1 : this.#now() - kept.keyChecked.at;
			if (kept.keyChecked && age >= 0 && age < KEY_CHECK_MS) return kept.keyChecked.works;

			let refusal = kept.keyRefusal;
			const checked = async (works: boolean) => {
				await this.#keep(wsToken, {
					keyRefusal: works ? undefined : refusal,
					keyChecked: { works, at: this.#now() }
				});
				return works;
			};
			if (refusal === undefined) {
				const said = invalid ? 'invalid' : await this.#askOfKey(wsToken);
				if (said !== 'invalid') return checked(said === 'works');
				refusal = { at: this.#now(), tries: 1 };
			}
			if (!(await this.#mayTryAgain('key', refusal))) return checked(false);
			const said = await this.#askOfKey(wsToken);
			if (said !== 'invalid') return checked(said === 'works');
			return this.#end(wsToken, { keyRefusal: { ...refusal, tries: 2, ended: true } });
		});
	}

	async #askOfKey(wsToken: string): Promise<'works' | 'invalid' | 'other'> {
		try {
			await this.#moodleApi().site.getSiteInfo(new MoodleTokenAuth(wsToken));
			return 'works';
		} catch (error) {
			if (!(error instanceof MoodleError)) throw error;
			return error.code === MoodleError.InvalidToken ? 'invalid' : 'other';
		}
	}

	/**
	 * Sends the private token for a web session, one that Moodle refused once more by the rule of
	 * refusal.ts. "Too soon" says nothing about the token, and changes nothing of that.
	 */
	async #autologin(secrets: Secrets, userid: number): Promise<string> {
		const { wsToken, privateToken, pagesRefusal } = secrets;
		if (pagesRefusal && !(await this.#mayTryAgain('privateToken', pagesRefusal))) {
			throw new ServiceDownError('moodleWeb', 'The private token was refused, but not for good');
		}
		const askedAt = (autologinAt: number | undefined) =>
			accountStore.updateSecrets(this.#id, (current) => ({ ...current, autologinAt }));
		// Before it is sent: a page left on the way has asked all the same.
		await askedAt(this.#now());
		let session: string;
		try {
			session = await this.#options.transport.autologin({
				wstoken: wsToken,
				privatetoken: privateToken,
				userid
			});
		} catch (error) {
			const refused = error instanceof MoodleSessionRenewalError ? error : undefined;
			if (refused?.moodleCode === 'invalidprivatetoken') {
				if (pagesRefusal) {
					return this.#end(wsToken, { pagesRefusal: { ...pagesRefusal, tries: 2, ended: true } });
				}
				await this.#keep(wsToken, { pagesRefusal: { at: this.#now(), tries: 1 } });
				throw new ServiceDownError('moodleWeb', 'The private token was refused, but not for good');
			}
			// Nothing Moodle counted, as far as this device can tell.
			if (refused?.kind !== 'rate_limited') await askedAt(secrets.autologinAt);
			if (refused?.kind === 'invalid_token') {
				await this.#checkKey(wsToken, refused.moodleCode === MoodleError.InvalidToken);
			}
			throw error;
		}
		if (pagesRefusal) await this.#keep(wsToken, { pagesRefusal: undefined });
		return session;
	}

	#mayTryAgain(kept: Kept, refusal: Refusal): Promise<boolean> {
		const { transport } = this.#options;
		const health = (refusedAt: number) => serviceHealth('moodle', transport, refusedAt, this.#now);
		return mayTryAgain(kept, refusal, health, this.#now);
	}

	/** Keeps what became of `wsToken` or its private token, unless the student replaced them meanwhile. */
	async #keep(wsToken: string, said: Partial<Secrets>): Promise<boolean> {
		let same = false;
		await accountStore.updateSecrets(this.#id, (current) => {
			same = current.wsToken === wsToken;
			return same ? { ...current, ...said } : current;
		});
		return same;
	}

	async #end(wsToken: string, said: Partial<Secrets>): Promise<never> {
		if (await this.#keep(wsToken, said)) throw this.#ended();
		throw new ServiceDownError('moodle', 'Refused, but the student signed in anew meanwhile');
	}

	/** What is kept for the account, there as long as it is signed in. */
	async #secrets(service: SignInNeed): Promise<Secrets> {
		const secrets = await accountStore.secrets(this.#id);
		if (secrets === undefined) throw new ReauthRequiredError(service, 'Signed out');
		return secrets;
	}

	/** The account's Moodle user, read from the site info when no login has stored it yet. */
	async #learning(api: MoodleApi, auth: MoodleTokenAuth): Promise<LearningIdentity> {
		const known = this.#options.account().learning;
		if (known !== null) return known;
		const learning = learningIdentity(await api.site.getSiteInfo(auth));
		this.#options.onLearning(learning);
		return learning;
	}

	async moodleWeb<T>(call: (moodleWeb: MoodleWebApi) => Promise<T | null>): Promise<T | null> {
		if (this.#jars.moodleWeb.get('MoodleSession', MOODLE_ORIGIN_URL) === undefined) {
			await this.#mintMoodleSession(undefined, undefined);
		}
		const staleSession = this.#jars.moodleWeb.get('MoodleSession', MOODLE_ORIGIN_URL);
		const staleVersion = this.#moodleWebVersion;
		const first = await call(this.#moodleWeb);
		if (first !== null) return first;
		await this.#mintMoodleSession(staleSession, staleVersion);
		return call(this.#moodleWeb);
	}

	#moodleApi(): MoodleApi {
		// Moodle formats strings and picks multilang blocks in the client's language.
		const lang = getLocale() === 'it' ? 'it' : 'en';
		let api = this.#moodle.get(lang);
		if (api === undefined) {
			api = createMoodleApi({ fetch: this.#options.transport.fetch({ timeoutMs: 30_000 }) }, lang);
			this.#moodle.set(lang, api);
		}
		return api;
	}

	/**
	 * Mints or rotates `MoodleSession` exclusively through Moodle's mobile autologin
	 * (`tool_mobile_get_autologin_key` → `autologin.php`), single-flighted across concurrent callers
	 * and tabs, and bounded by Moodle's six-minute per-user cooldown.
	 */
	#mintMoodleSession(
		staleCookie: string | undefined,
		staleVersion: number | undefined
	): Promise<void> {
		return singleFlight(`auth:${this.#id}:moodleWeb`, async () => {
			const inMemory = this.#jars.moodleWeb.get('MoodleSession', MOODLE_ORIGIN_URL);
			// Lazy initial mint: another concurrent caller already minted a session.
			if (staleCookie === undefined && staleVersion === undefined && inMemory !== undefined) {
				return;
			}
			// Renewal after expiry: another concurrent caller already rotated in place.
			if (
				staleVersion !== undefined &&
				this.#moodleWebVersion !== staleVersion &&
				inMemory !== undefined
			) {
				return;
			}

			// Another tab may have stored a fresh MoodleSession while we waited on the lock.
			const stored = await accountStore.jar(this.#id, 'moodleWeb');
			const fromStore = new CookieJar(stored).get('MoodleSession', MOODLE_ORIGIN_URL);
			if (fromStore !== undefined && fromStore !== staleCookie) {
				this.#setMoodleSessionCookie(fromStore);
				return;
			}

			// Timed by hand: the cooldown below skips the renewal, which then isn't one to report.
			const renewing = telemetry.start('session_renew', { service: 'moodle_web' });
			let skipped = false;
			try {
				const secrets = await this.#secrets('moodle');
				if (secrets.keyRefusal?.ended || secrets.pagesRefusal?.ended) {
					skipped = true;
					throw this.#ended();
				}
				const userid = await this.#moodleUserId(secrets.wsToken);

				// Whichever tab or visit asked last. Not where the clock was set back since.
				const since = this.#now() - (secrets.autologinAt ?? -Infinity);
				if (since >= 0 && since < AUTOLOGIN_COOLDOWN_MS) {
					skipped = true;
					const retryAfterMs = AUTOLOGIN_COOLDOWN_MS - since;
					throw new MoodleSessionRenewalError(
						'rate_limited',
						`Moodle autologin cooldown active (${Math.ceil(retryAfterMs / 1000)}s remaining)`,
						{ retryAfterMs }
					);
				}

				const session = await this.#autologin(secrets, userid);
				renewing.stop('ok');
				if (this.#retired) return;
				this.#setMoodleSessionCookie(session);
			} catch (error) {
				if (!skipped) renewing.fail(error);
				throw error;
			}
		});
	}

	async #moodleUserId(wsToken: string): Promise<number> {
		const known = this.#options.account().learning?.userId;
		if (known !== undefined) return known;
		const learning = await this.#learning(this.#moodleApi(), new MoodleTokenAuth(wsToken));
		return learning.userId;
	}

	#setMoodleSessionCookie(value: string): void {
		this.#jars.moodleWeb.clear();
		this.#jars.moodleWeb.set(moodleSessionCookie(value));
		this.#moodleWebVersion += 1;
	}

	/** Only the student can sign in to E-Learning again. */
	#ended(): ReauthRequiredError {
		this.#reauthRequired('moodle');
		return new ReauthRequiredError('moodle', "The account's E-Learning sign-in ended");
	}

	/** A request still in flight when this session was replaced has no say about the new one. */
	#reauthRequired(service: SignInNeed): void {
		if (!this.#retired) this.#options.onReauthRequired(service);
	}

	async #credentials(): Promise<Esse3Credentials | undefined> {
		const secrets = await accountStore.secrets(this.#id);
		return secrets && { username: this.#options.account().username, password: secrets.password };
	}
}

function moodleSessionCookie(value: string): Cookie {
	return {
		name: 'MoodleSession',
		value,
		domain: MOODLE_HOST,
		hostOnly: true,
		path: '/',
		secure: true
	};
}

/**
 * Times `run`, a session's real renewal against `service` (never one another caller or tab
 * already did), as the `session_renew` journey.
 */
function renewal<T>(service: TelemetryService, run: () => Promise<T>): Promise<T> {
	return telemetry.trace('session_renew', run, { service });
}
