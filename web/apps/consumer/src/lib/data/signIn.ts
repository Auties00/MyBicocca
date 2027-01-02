import { deadline } from '#lib/api/signals.ts';
import { MoodleTokenAuth, createMoodleApi } from '@mybicocca/data-api/elearning';
import { createEsse3Api, type Esse3User } from '@mybicocca/data-api/esse3';
import { CredentialsRefusedError, mintEsse3Jwt, type Esse3Jwt } from '#lib/api/auth/esse3Token.ts';
import type { MoodleTokens } from '#lib/api/auth/moodleAuth.ts';
import { CookieJar } from '#lib/api/cookies.ts';
import { LoginError } from '#lib/api/errors.ts';
import type { Transport } from '#lib/api/transport.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { learningIdentity, toCareers, type Career, type LearningIdentity } from './account.ts';
import { toDataError } from './errors.ts';

/**
 * `timeout`: the servers took too long, as opposed to a network that is down (`no_connection`) and to a
 * service that answers that it is (`unavailable`).
 */
export type SignInFailure =
	| 'bad_credentials'
	| 'already_signed_in'
	/** Signing an account in again, its student signed in as someone else: nothing was kept of it. */
	| 'other_account'
	| 'no_connection'
	| 'timeout'
	| 'unavailable'
	| 'unknown';

/** The longest an Esse3 verification may take, whatever the servers do. */
const ESSE3_DEADLINE_MS = 90_000;
/** The longest a Moodle token verification may take. */
const MOODLE_DEADLINE_MS = 30_000;

/** A verified Esse3 sign-in, staged before onboarding finishes. */
export interface VerifiedEsse3Session {
	username: string;
	password: string;
	user: Esse3User;
	careers: Career[];
	esse3Jwt: Esse3Jwt;
}

/** A verified Moodle mobile-token sign-in, staged before onboarding finishes. */
export interface VerifiedElearningSession {
	wsToken: string;
	privateToken: string;
	learning: LearningIdentity;
}

/**
 * Verifies Esse3 credentials via REST JWT minting and reads the student's user profile and
 * careers, without persisting anything to the vault yet. The password is sent once, whatever comes back:
 * the token it brings is good for all that is read here.
 */
export async function verifyEsse3SignIn(
	transport: Transport,
	username: string,
	password: string
): Promise<{ ok: true; session: VerifiedEsse3Session } | { ok: false; reason: SignInFailure }> {
	const signal = deadline(ESSE3_DEADLINE_MS);
	const send = transport.fetch({ jar: new CookieJar(), timeoutMs: 60_000, signal });

	try {
		const esse3Jwt = await mintEsse3Jwt(send, { username, password });
		const esse3 = createEsse3Api({
			fetch: (input, init = {}) => {
				const headers = new Headers(init.headers);
				headers.set('Authorization', `Bearer ${esse3Jwt.jwt}`);
				return send(input, { ...init, headers });
			}
		});
		const [session, careers, segments] = await Promise.all([
			esse3.auth.login(),
			esse3.careers.getCareers(),
			esse3.transcript.getCareerSegments({ optionalFields: 'tipoCorsoCod' }).catch(() => [])
		]);
		const mapped = toCareers(careers, segments);
		if (mapped.length === 0) return { ok: false, reason: 'unknown' };
		return {
			ok: true,
			session: {
				username,
				password,
				user: session.user,
				careers: mapped,
				esse3Jwt
			}
		};
	} catch (error) {
		return { ok: false, reason: classifySignInFailure([error]) };
	}
}

/**
 * Verifies a Moodle mobile `wsToken` (obtained from the remote browser `launch.php` callback)
 * against `core_webservice_get_site_info` and returns the student's Moodle identity.
 */
export async function verifyMoodleTokens(
	transport: Transport,
	tokens: MoodleTokens
): Promise<{ ok: true; session: VerifiedElearningSession } | { ok: false; reason: SignInFailure }> {
	const signal = deadline(MOODLE_DEADLINE_MS);
	try {
		const api = createMoodleApi(
			{ fetch: transport.fetch({ timeoutMs: MOODLE_DEADLINE_MS, signal }) },
			getLocale() === 'it' ? 'it' : 'en'
		);
		const site = await api.site.getSiteInfo(new MoodleTokenAuth(tokens.wsToken));
		return {
			ok: true,
			session: {
				wsToken: tokens.wsToken,
				privateToken: tokens.privateToken,
				learning: learningIdentity(site)
			}
		};
	} catch (error) {
		return { ok: false, reason: classifySignInFailure([error]) };
	}
}

/**
 * Why a sign-in failed, as the onboarding and reauth UI report it: refused credentials first, then
 * a device offline, servers too slow, servers unreachable or down, else unknown.
 */
export function classifySignInFailure(errors: readonly unknown[]): SignInFailure {
	const refused = errors.some(
		(error) =>
			error instanceof CredentialsRefusedError ||
			(error instanceof LoginError && error.badCredentials)
	);
	if (refused) return 'bad_credentials';
	const kinds = new Set(
		errors.flatMap((error) => (error instanceof LoginError ? [] : [toDataError(error).kind]))
	);
	if (kinds.has('offline')) return 'no_connection';
	if (kinds.has('timeout')) return 'timeout';
	if (kinds.has('network')) return 'no_connection';
	return kinds.has('unavailable') ? 'unavailable' : 'unknown';
}
