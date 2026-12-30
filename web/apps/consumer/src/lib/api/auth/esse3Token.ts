import { Esse3Error } from '@mybicocca/data-api/esse3';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import type { Health } from '../health.ts';
import { beforeSent, ReauthRequiredError, ServiceDownError } from '../errors.ts';
import { apart, mayTryAgain, type Refusal } from './refusal.ts';

const JWT_URL = 'https://s3w.si.unimib.it/e3rest/api/login/jwt/new';
/** Mint the next token this long before expiry, so no request leaves with a dying one. */
const RENEW_MARGIN_MS = 60_000;
/** A token closer than this to expiry can't be trusted to mint the next one. */
const CHAIN_MARGIN_MS = 5_000;
/** Esse3's tokens live five minutes; used when one carries no readable lifetime. */
const DEFAULT_LIFETIME_MS = 300_000;

export interface Esse3Credentials {
	/** The full e-mail form, as Basic auth expects it. */
	username: string;
	password: string;
}

/** A token and when it lapses, in this device's clock. */
export interface Esse3Jwt {
	jwt: string;
	expiresAt: number;
}

/** Esse3 refused a username and password: a 401, or the 403 that says so. */
export class CredentialsRefusedError extends Error {
	override readonly name = 'CredentialsRefusedError';

	constructor(readonly status: number) {
		super(`Esse3 refused the credentials (${status})`);
	}
}

/** What became of `password` and couldn't be kept (storage full); no refusal: the one of `at` is over. */
export interface Unkept {
	last?: { password: string; at: number; refusal?: Refusal };
}

export interface Esse3TokenOptions {
	/** Reaches Esse3 (through the relay). */
	send: typeof fetch;
	/** The saved credentials, read only when a token must be minted from scratch; none once signed out. */
	credentials: () => Promise<Esse3Credentials | undefined>;
	/** Whether Esse3 is up, asked after `refusedAt`. */
	health: (refusedAt: number) => Promise<Health>;
	/** Keeps tokens across reloads, and reads one another tab minted meanwhile. */
	store?: { read(): Promise<Esse3Jwt | undefined>; write(jwt: Esse3Jwt): Promise<void> };
	/**
	 * Keeps what became of the saved password, across reloads and tabs. `write` is for `password` alone,
	 * and does nothing once another is saved. By default it is known to this token only.
	 */
	refusals?: {
		read(): Promise<Refusal | undefined>;
		write(password: string, refusal: Refusal | undefined): Promise<void>;
	};
	/** What `refusals` couldn't keep, for this page load: the account's tokens share one. */
	unkept?: Unkept;
	/** Serializes minting across tabs; tells what runs whether it still has the lock. */
	lock?: <T>(run: (holds: () => boolean) => Promise<T>) => Promise<T>;
	/** Told when only the user can restore access: the saved password doesn't work any more. */
	onReauthRequired?: () => void;
	/**
	 * Wraps each real mint (not the adoption of a token another tab stored), so telemetry can time
	 * the renewal; it must return what `run` returns and rethrow what it throws.
	 */
	trace?: <T>(run: () => Promise<T>) => Promise<T>;
	now?: () => number;
}

/**
 * The rolling Esse3 JWT. The password (Basic) only ever mints a token: every other call carries
 * `Bearer <jwt>`, and a still-valid token mints its successor, so the password crosses the relay
 * only after a token lapsed. `/jwt/refresh` is broken server-side and never used.
 */
export class Esse3Token {
	readonly #options: Esse3TokenOptions;
	readonly #refusals: NonNullable<Esse3TokenOptions['refusals']>;
	#jwt: string | undefined;
	#expiresAt = 0;
	#minting: Promise<string> | undefined;
	/** Of the account, where its next token must know it too. */
	readonly #unkept: Unkept;
	/** Sends a refused password the second time, though nothing asks for a token by then. */
	#again: ReturnType<typeof setTimeout> | undefined;

	constructor(options: Esse3TokenOptions, initial?: Esse3Jwt) {
		this.#options = options;
		this.#unkept = options.unkept ?? {};
		let own: Refusal | undefined;
		this.#refusals = options.refusals ?? {
			read: async () => own,
			write: async (_password, refusal) => void (own = refusal)
		};
		if (initial !== undefined) this.#adopt(initial);
	}

	/** The `Authorization` for the next request, minting a token when this one is about to lapse. */
	async authorization(): Promise<string> {
		if (this.#jwt !== undefined && this.#expiresAt - this.#now() > RENEW_MARGIN_MS) {
			return `Bearer ${this.#jwt}`;
		}
		return `Bearer ${await this.#mint(false)}`;
	}

	/**
	 * Mints a token in place of `refused`, the `Authorization` Esse3 refused, from the password. Once per
	 * token: where another took its place meanwhile (several requests refused with one token), that one.
	 */
	async renew(refused: string): Promise<string> {
		if (this.#jwt !== undefined && refused !== `Bearer ${this.#jwt}`) return this.authorization();
		return `Bearer ${await this.#mint(true)}`;
	}

	/** Another token took over: this one settles nothing any more. */
	stop(): void {
		clearTimeout(this.#again);
	}

	#mint(refused: boolean): Promise<string> {
		const lock = this.#options.lock ?? ((run) => run(() => true));
		this.#minting ??= lock((holds) => this.#mintNow(refused, holds)).finally(() => {
			this.#minting = undefined;
		});
		return this.#minting;
	}

	async #mintNow(refused: boolean, holds: () => boolean): Promise<string> {
		const rejected = refused ? this.#jwt : undefined;
		const stored = await this.#options.store?.read();
		if (stored !== undefined && stored.jwt !== this.#jwt && stored.jwt !== rejected) {
			this.#adopt(stored);
			if (this.#expiresAt - this.#now() > RENEW_MARGIN_MS) return stored.jwt;
		}
		const trace = this.#options.trace ?? ((run) => run());
		return trace(() => this.#mintFresh(refused, holds));
	}

	/** Mints from the token in use while it still can, else from the password. */
	async #mintFresh(refused: boolean, holds: () => boolean): Promise<string> {
		if (!refused && this.#jwt !== undefined && this.#expiresAt - this.#now() > CHAIN_MARGIN_MS) {
			try {
				return await this.#keep(
					await requestJwt(this.#options.send, `Bearer ${this.#jwt}`, this.#now)
				);
			} catch (error) {
				// Only a token refused: with Esse3 down, the password would do no better.
				if (!(error instanceof Esse3Error) || error.status >= 500) throw error;
			}
		}
		const credentials = await this.#options.credentials();
		if (credentials === undefined) throw new ReauthRequiredError('esse3', 'Signed out');
		const { password } = credentials;
		let refusal = await this.#refusal(password);
		if (refusal === undefined) {
			try {
				return await this.#keep(await mintEsse3Jwt(this.#options.send, credentials, this.#now));
			} catch (error) {
				if (!(error instanceof CredentialsRefusedError)) throw error;
			}
			// Another tab that didn't get the lock may have sent it as well.
			const other = await this.#refusal(password).catch(() => undefined);
			refusal = other?.ended ? other : { at: other?.at ?? this.#now(), tries: other ? 2 : 1 };
			await this.#remember(password, refusal.at, refusal);
		}
		return this.#settle(credentials, refusal, holds);
	}

	/**
	 * Sends a password Esse3 refused once more, when the rule (refusal.ts) lets it, or has the student
	 * asked. Until then Esse3 is unavailable.
	 */
	async #settle(
		credentials: Esse3Credentials,
		refusal: Refusal,
		holds: () => boolean
	): Promise<string> {
		const { password } = credentials;
		const { at, tries, ended } = refusal;
		if (ended) throw this.#reauth();
		// Without the lock, or no longer: another tab may be about to send it.
		const alone = () => {
			if (!holds()) throw new ServiceDownError('esse3', 'Another tab settles the refusal');
		};
		alone();
		clearTimeout(this.#again);
		const wait = apart('password', refusal, this.#now());
		if (wait > 0) this.#again = setTimeout(() => void this.#mint(false).catch(() => {}), wait);
		if (!(await mayTryAgain('password', refusal, this.#options.health, this.#now))) {
			throw new ServiceDownError('esse3', 'The password was refused, but not for good');
		}
		alone();
		if (tries === 1) {
			await this.#remember(password, at, { at, tries: 2 });
			alone();
			try {
				const jwt = await this.#keep(
					await mintEsse3Jwt(this.#options.send, credentials, this.#now)
				);
				await this.#remember(password, at);
				return jwt;
			} catch (error) {
				if (!(error instanceof CredentialsRefusedError)) throw error;
			}
		}
		await this.#remember(password, at, { at, tries: 2, ended: true });
		throw this.#reauth();
	}

	/** What became of `password`: as kept, or as this tab knows better because it couldn't be kept. */
	async #refusal(password: string): Promise<Refusal | undefined> {
		const own = this.#unkept.last;
		if (own?.password !== password) return this.#refusals.read();
		const kept = await this.#refusals.read().catch(() => undefined);
		// Another tab's refusal of later on is not the one that is over.
		if (!own.refusal && kept && kept.at !== own.at) {
			this.#unkept.last = undefined;
			return kept;
		}
		if (own.refusal && kept && steps(kept) >= steps(own.refusal)) {
			this.#unkept.last = undefined;
			return kept;
		}
		await this.#remember(password, own.at, own.refusal);
		return own.refusal;
	}

	/**
	 * Keeps what became of `password`, refused first at `at`. Where it can't be kept this tab still knows:
	 * a refused password must not go out with every request because the storage is full.
	 */
	async #remember(password: string, at: number, refusal?: Refusal): Promise<void> {
		this.#unkept.last = { password, at, refusal };
		try {
			await this.#refusals.write(password, refusal);
			this.#unkept.last = undefined;
		} catch {
			// Written again when it is next asked for.
		}
	}

	async #keep(minted: Esse3Jwt): Promise<string> {
		this.#adopt(minted);
		// It works for this tab, kept or not.
		await this.#options.store?.write(minted).catch(() => undefined);
		return minted.jwt;
	}

	#adopt({ jwt, expiresAt }: Esse3Jwt): void {
		this.#jwt = jwt;
		this.#expiresAt = expiresAt;
	}

	#reauth(): ReauthRequiredError {
		this.#options.onReauthRequired?.();
		return new ReauthRequiredError('esse3', 'Esse3 refuses the saved password');
	}

	readonly #now = (): number => (this.#options.now ?? Date.now)();
}

/** How far a refusal has come: refused once, sent twice, over. */
const steps = ({ tries, ended }: Refusal) => tries + (ended ? 1 : 0);

/**
 * A token from the username and password, sent once. Throws {@link CredentialsRefusedError} when Esse3
 * refuses them, and only then.
 */
export async function mintEsse3Jwt(
	send: typeof fetch,
	credentials: Esse3Credentials,
	now: () => number = Date.now
): Promise<Esse3Jwt> {
	try {
		return await requestJwt(send, basic(credentials), now);
	} catch (error) {
		if (error instanceof Esse3Error && refusesCredentials(error)) {
			throw new CredentialsRefusedError(error.status);
		}
		throw error;
	}
}

async function requestJwt(
	send: typeof fetch,
	authorization: string,
	now: () => number
): Promise<Esse3Jwt> {
	const response = await send(JWT_URL, {
		headers: { Authorization: authorization, Accept: 'application/json' },
		// The password goes to this address alone, once.
		redirect: 'manual'
	});
	const body = (await response.json().catch(() => undefined)) as
		Record<string, unknown> | undefined;
	const jwt = body?.jwt;
	if (response.ok && typeof jwt === 'string' && jwt !== '') {
		return { jwt, expiresAt: now() + lifetime(jwt) };
	}
	// A page in the place of a token: maintenance, with status 200 or somewhere else.
	if (response.status < 400) {
		throw new ServiceDownError('esse3', `No token in the answer (${response.status})`);
	}
	const code = typeof body?.retCode === 'number' ? String(body.retCode) : undefined;
	const serverMessage = typeof body?.retErrMsg === 'string' ? body.retErrMsg : undefined;
	const message = serverMessage ?? code ?? `Request failed with status ${response.status}`;
	throw new Esse3Error(new ApiFailure(response.status, code, message, serverMessage), [
		'AUTHENTICATED_USER'
	]);
}

function notSent(error: unknown): never {
	throw beforeSent(error);
}

/** How many addresses that refuse a fresh token are remembered (`withEsse3Auth`). */
const REFUSING_KEPT = 50;

/**
 * Sends Esse3 requests with the rolling token; a 401 mints a new one and retries once, and a
 * second 401 reaches the SDK, which throws it as an `Esse3Error`. An address that refused the token
 * minted for it as well refuses the student, not the token (something they may not see): asked again,
 * its 401 reaches the SDK at once, rather than send the password each time. Until it answers otherwise.
 *
 * Where no token could be had, the error says that the request was never done (`wasUnsent`).
 */
export function withEsse3Auth(send: typeof fetch, token: Esse3Token): typeof fetch {
	const refusing = new Set<string>();
	return async (input, init = {}) => {
		const attempt = (authorization: string) => {
			const headers = new Headers(init.headers);
			headers.set('Authorization', authorization);
			return send(input, { ...init, headers });
		};
		// By method too: what refuses a reading of an address need not refuse a booking sent to it.
		const method = init.method ?? (input instanceof Request ? input.method : 'GET');
		const address = `${method} ${input instanceof Request ? input.url : String(input)}`;
		const authorization = await token.authorization().catch(notSent);
		const response = await attempt(authorization);
		if (response.status !== 401) {
			refusing.delete(address);
			return response;
		}
		if (refusing.has(address)) return response;
		await response.body?.cancel();
		const again = await attempt(await token.renew(authorization).catch(notSent));
		if (again.status !== 401) refusing.delete(address);
		else {
			refusing.add(address);
			if (refusing.size > REFUSING_KEPT) refusing.delete(refusing.values().next().value as string);
		}
		return again;
	};
}

/**
 * Whether an answer to the credentials refuses them: a 401, or the 403 `/login/jwt/new` gives a wrong
 * password ("credenziali (user_id e/o password) non valide"). A 5xx never does, whatever it says.
 */
function refusesCredentials({ status, serverMessage }: Esse3Error): boolean {
	return (
		status === 401 ||
		(status === 403 && (serverMessage ?? '').toLowerCase().includes('credenziali'))
	);
}

/** `Basic` credentials; `btoa` alone fails on characters outside Latin-1. */
export function basic({ username, password }: Esse3Credentials): string {
	const bytes = new TextEncoder().encode(`${username}:${password}`);
	return `Basic ${btoa(String.fromCharCode(...bytes))}`;
}

/** How long `jwt` lives, from its own claims so a skewed device clock doesn't matter. */
function lifetime(jwt: string): number {
	try {
		const part = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
		const claims = JSON.parse(atob(part)) as { iat?: unknown; exp?: unknown };
		if (typeof claims.exp === 'number' && typeof claims.iat === 'number') {
			return (claims.exp - claims.iat) * 1000;
		}
	} catch {
		// An unreadable token gets the default lifetime.
	}
	return DEFAULT_LIFETIME_MS;
}
