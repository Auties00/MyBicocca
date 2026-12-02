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
	type Esse3Jwt
} from '#lib/api/auth/esse3Token.ts';
import { MOODLE_URL } from '#lib/api/auth/moodleAuth.ts';
import { deviceClients, type DeviceClients } from '#lib/api/clients.ts';
import { CookieJar, type Cookie } from '#lib/api/cookies.ts';
import { ReauthRequiredError, type AuthService } from '#lib/api/errors.ts';
import type { Transport } from '#lib/api/transport.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { learningIdentity, type Account, type LearningIdentity } from './account.ts';
import { accountStore, type JarName } from './accountStore.ts';
import { singleFlight, withLock } from './locks.ts';

/**
 * The SDK clients of one account, signed in and renewed as needed. Pass an account's own
 * `AccountApi` to its queries; never reuse one account's clients for another.
 */
export interface AccountApi extends DeviceClients {
	/** Esse3 REST: every call carries the rolling JWT, re-minted on expiry and on a 401. */
	readonly esse3: Esse3Api;
	/**
	 * Runs Moodle web service calls with the account's mobile token and Moodle user; an
	 * `invalidtoken` (or missing token) emits `reauth_required` for Moodle so the user can sign in
	 * again via the remote browser.
	 */
	moodle<T>(
		call: (moodle: MoodleApi, auth: MoodleTokenAuth, user: LearningIdentity) => Promise<T>
	): Promise<T>;
	/**
	 * Runs Moodle page scrapes with the account's `MoodleSession`. `call` returns null when the
	 * page shows the session expired: the session is renewed via Moodle's mobile autologin endpoint
	 * (`wsToken` + `privateToken`) and `call` runs once more; a second null is returned as is.
	 */
	moodleWeb<T>(call: (moodleWeb: MoodleWebApi) => Promise<T | null>): Promise<T | null>;
}

export interface AccountSessionOptions {
	transport: Transport;
	/** The account as stored now; it changes with career picks and refreshes. */
	account: () => Account;
	/** The password when "remember" is off: known to this tab only. */
	password?: string;
	/** Told when only the user can restore access to `service`. */
	onReauthRequired: (service: AuthService) => void;
	/** Told the Moodle identity a login found, for an account signed in without one. */
	onLearning: (learning: LearningIdentity) => void;
}

/** The {@link AccountApi} of one account. */
export class AccountSession implements AccountApi {
	readonly esse3: Esse3Api;
	readonly kaltura: DeviceClients['kaltura'];
	readonly easyStaff: DeviceClients['easyStaff'];
	readonly planning: DeviceClients['planning'];
	readonly affluences: DeviceClients['affluences'];
	readonly compass: DeviceClients['compass'];
	readonly moodleWebPublic: DeviceClients['moodleWebPublic'];

	readonly #options: AccountSessionOptions;
	readonly #id: string;
	readonly #jars: Record<JarName, CookieJar>;
	readonly #moodle = new Map<string, MoodleApi>();
	readonly #moodleWeb: MoodleWebApi;
	/** Set once another session replaced this one, or the account signed out. */
	#retired = false;

	private constructor(
		options: AccountSessionOptions,
		cookies: Record<JarName, Cookie[]>,
		esse3Jwt: Esse3Jwt | undefined
	) {
		this.#options = options;
		const id = options.account().id;
		this.#id = id;
		const persisted = (name: JarName): CookieJar => {
			const jar: CookieJar = new CookieJar(cookies[name], () => {
				if (!this.#retired) void accountStore.saveJar(id, name, jar.cookies());
			});
			return jar;
		};
		const jars = { moodleWeb: persisted('moodleWeb') };
		this.#jars = jars;
		const { transport } = options;
		const token = new Esse3Token(
			{
				send: transport.fetch({ jar: new CookieJar(), timeoutMs: 60_000 }),
				credentials: () => this.#credentials(),
				store: {
					read: async () => (await accountStore.secrets(id)).esse3Jwt,
					write: async (jwt) => {
						if (this.#retired) return;
						await accountStore.updateSecrets(id, (current) => ({ ...current, esse3Jwt: jwt }));
					}
				},
				lock: (run) => withLock(`auth:${id}:esse3`, run),
				onReauthRequired: () => this.#reauthRequired('esse3')
			},
			esse3Jwt
		);
		this.esse3 = createEsse3Api({
			fetch: withEsse3Auth(transport.fetch({ jar: new CookieJar(), timeoutMs: 60_000 }), token)
		});
		this.#moodleWeb = createMoodleWebApi({
			fetch: transport.fetch({ jar: jars.moodleWeb, redirect: 'follow', timeoutMs: 30_000 })
		});
		const device = deviceClients(transport);
		this.kaltura = device.kaltura;
		this.easyStaff = device.easyStaff;
		this.planning = device.planning;
		this.affluences = device.affluences;
		this.compass = device.compass;
		this.moodleWebPublic = device.moodleWebPublic;
	}

	/** Opens the account's session from what the vault keeps. */
	static async open(options: AccountSessionOptions): Promise<AccountSession> {
		const id = options.account().id;
		const [secrets, moodleWeb] = await Promise.all([
			accountStore.secrets(id),
			accountStore.jar(id, 'moodleWeb')
		]);
		return new AccountSession(options, { moodleWeb }, secrets.esse3Jwt);
	}

	/**
	 * Stops keeping what this session's requests still bring back (renewed tokens, cookies), once
	 * a new session replaced it or the account signed out: they would overwrite the new session's,
	 * or bring a wiped account back into the vault.
	 */
	retire(): void {
		this.#retired = true;
	}

	async moodle<T>(
		call: (moodle: MoodleApi, auth: MoodleTokenAuth, user: LearningIdentity) => Promise<T>
	): Promise<T> {
		const api = this.#moodleApi();
		const secrets = await accountStore.secrets(this.#id);
		const wsToken = secrets.wsToken;
		if (wsToken === undefined) {
			this.#reauthRequired('moodle');
			throw new ReauthRequiredError('moodle', 'No stored Moodle token');
		}
		try {
			const auth = new MoodleTokenAuth(wsToken);
			return await call(api, auth, await this.#learning(api, auth));
		} catch (error) {
			if (error instanceof MoodleError && error.code === MoodleError.InvalidToken) {
				this.#reauthRequired('moodle');
			}
			throw error;
		}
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
		const session = this.#jars.moodleWeb.get('MoodleSession', new URL(MOODLE_URL));
		if (session !== undefined) {
			const first = await call(this.#moodleWeb);
			if (first !== null) return first;
		}
		const renewed = await this.#renewMoodleSession(session);
		if (!renewed) return null;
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
	 * Renews `MoodleSession` via the relay's autologin endpoint using the mobile tokens (no IdP
	 * password scraping). Skipped when another tab replaced `stale` meanwhile.
	 */
	#renewMoodleSession(stale: string | undefined): Promise<boolean> {
		return singleFlight(`auth:${this.#id}:moodleWeb`, async () => {
			const moodle = new URL(MOODLE_URL);
			const stored = await accountStore.jar(this.#id, 'moodleWeb');
			const current = new CookieJar(stored).get('MoodleSession', moodle);
			if (current !== undefined && current !== stale) {
				adoptCookies(this.#jars.moodleWeb, new CookieJar(stored), moodle.hostname);
				return true;
			}
			const secrets = await accountStore.secrets(this.#id);
			const userid = this.#options.account().learning?.userId;
			if (secrets.wsToken === undefined || !secrets.privateToken || userid === undefined) {
				this.#reauthRequired('moodle');
				return false;
			}
			const session = await this.#options.transport.autologin({
				wstoken: secrets.wsToken,
				privatetoken: secrets.privateToken,
				userid
			});
			if (session !== undefined) {
				this.#jars.moodleWeb.set({
					name: 'MoodleSession',
					value: session,
					domain: moodle.hostname,
					hostOnly: true,
					path: '/',
					secure: true
				});
				return true;
			}
			return false;
		});
	}

	/** A request still in flight when this session was replaced has no say about the new one. */
	#reauthRequired(service: AuthService): void {
		if (!this.#retired) this.#options.onReauthRequired(service);
	}

	async #credentials(): Promise<Esse3Credentials | undefined> {
		const password = this.#options.password ?? (await accountStore.secrets(this.#id)).password;
		return password === undefined
			? undefined
			: { username: this.#options.account().username, password };
	}
}

/** Replaces `target`'s cookies for `host` with those `source` holds for it. */
function adoptCookies(target: CookieJar, source: CookieJar, host: string): void {
	for (const cookie of target.forHost(host)) target.set({ ...cookie, expires: 0 });
	for (const cookie of source.forHost(host)) target.set(cookie);
}
