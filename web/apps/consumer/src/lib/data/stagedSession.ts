import { MoodleTokenAuth, createMoodleApi, type MoodleApi } from '@mybicocca/data-api/elearning';
import { createEsse3Api } from '@mybicocca/data-api/esse3';
import { Esse3Token, withEsse3Auth } from '#lib/api/auth/esse3Token.ts';
import { deviceClients } from '#lib/api/clients.ts';
import { CookieJar } from '#lib/api/cookies.ts';
import { ReauthRequiredError } from '#lib/api/errors.ts';
import type { Transport } from '#lib/api/transport.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import type { AccountApi } from './accountSession.ts';
import { serviceHealth } from './serviceHealth.ts';
import type { VerifiedElearningSession, VerifiedEsse3Session } from './signIn.ts';

/**
 * The clients of a sign-in onboarding has verified but not stored yet: Esse3 with the staged
 * token and password, Moodle with the staged mobile token once that step is done. Nothing is
 * written to the vault, so leaving onboarding leaves no account behind; the account's own
 * `AccountSession` takes over when onboarding commits.
 */
export function stagedApi(
	transport: Transport,
	esse3: VerifiedEsse3Session,
	elearning: () => VerifiedElearningSession | null
): AccountApi {
	const token = new Esse3Token(
		{
			send: transport.fetch({ jar: new CookieJar(), timeoutMs: 60_000 }),
			credentials: async () => ({ username: esse3.username, password: esse3.password }),
			health: (refusedAt) => serviceHealth('esse3', transport, refusedAt)
		},
		esse3.esse3Jwt
	);
	const moodle = new Map<string, MoodleApi>();
	return {
		...deviceClients(transport),
		esse3: createEsse3Api({
			fetch: withEsse3Auth(transport.fetch({ jar: new CookieJar(), timeoutMs: 60_000 }), token)
		}),
		async moodle(call) {
			const staged = elearning();
			if (staged === null) throw new ReauthRequiredError('moodle', 'E-learning is not connected');
			const lang = getLocale() === 'it' ? 'it' : 'en';
			let api = moodle.get(lang);
			if (api === undefined) {
				api = createMoodleApi({ fetch: transport.fetch({ timeoutMs: 30_000 }) }, lang);
				moodle.set(lang, api);
			}
			return call(api, new MoodleTokenAuth(staged.wsToken), staged.learning);
		},
		/* Moodle's pages need a stored session: nothing in onboarding reads them. */
		moodleWeb() {
			return Promise.reject(new ReauthRequiredError('moodleWeb', 'No Moodle session yet'));
		}
	};
}
