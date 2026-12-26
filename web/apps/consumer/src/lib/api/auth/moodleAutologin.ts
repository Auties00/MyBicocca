import { deadline } from '#lib/api/signals.ts';
import {
	AUTOLOGIN_PATH,
	type AutologinRequest,
	type AutologinResponse
} from '@mybicocca/relay/protocol';
import { NetworkError, RelayError } from '../errors.ts';

/** Moodle enforces one autologin key per user every six minutes. */
export const AUTOLOGIN_COOLDOWN_MS = 6 * 60_000;

const INVALID_TOKEN_CODES: ReadonlySet<string> = new Set([
	'invalidtoken',
	'invalidprivatetoken',
	'accessexception'
]);

export type MoodleSessionRenewalKind =
	/** Asked too soon after another. */
	| 'rate_limited'
	/** Moodle refused the key or the private token, named by `moodleCode`. */
	| 'invalid_token'
	/** Moodle gave no session for another reason: nothing the student can do. */
	| 'failed';

/**
 * Typed failure from Moodle's mobile autologin (`tool_mobile_get_autologin_key` → `autologin.php`),
 * mirroring Android's `ElearningSessionRenewalException`.
 */
export class MoodleSessionRenewalError extends Error {
	override readonly name = 'MoodleSessionRenewalError';
	readonly kind: MoodleSessionRenewalKind;
	readonly retryAfterMs: number | undefined;
	readonly moodleCode: string | undefined;

	constructor(
		kind: MoodleSessionRenewalKind,
		message: string,
		options: ErrorOptions & { retryAfterMs?: number; moodleCode?: string } = {}
	) {
		super(message, options);
		this.kind = kind;
		this.retryAfterMs = options.retryAfterMs;
		this.moodleCode = options.moodleCode;
	}
}

/**
 * Mints a fresh `MoodleSession` from the mobile tokens through the relay's composite autologin
 * endpoint. Throws {@link MoodleSessionRenewalError} on token refusal, six-minute lockout, or a
 * failed landing; transport timeouts/network errors propagate as-is.
 */
export async function moodleAutologin(
	request: AutologinRequest,
	send: typeof fetch = (input, init) => fetch(input, init)
): Promise<string> {
	let response: Response;
	try {
		response = await send(AUTOLOGIN_PATH, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(request),
			credentials: 'omit',
			signal: deadline(45_000)
		});
	} catch (error) {
		if (error instanceof TypeError) {
			throw new NetworkError(error.message, { cause: error, offline: navigator.onLine === false });
		}
		throw error;
	}
	if (response.ok) {
		const session = ((await response.json()) as Partial<AutologinResponse>).moodleSession?.trim();
		if (session) return session;
		throw new MoodleSessionRenewalError('failed', 'Moodle autologin returned no session cookie');
	}
	const error = await RelayError.from(response);
	if (error.code === 'autologin_too_soon') {
		throw new MoodleSessionRenewalError('rate_limited', error.message, {
			retryAfterMs: AUTOLOGIN_COOLDOWN_MS,
			cause: error
		});
	}
	if (error.code === 'autologin_refused') {
		const kind =
			error.moodleCode !== undefined && INVALID_TOKEN_CODES.has(error.moodleCode)
				? 'invalid_token'
				: 'failed';
		throw new MoodleSessionRenewalError(kind, error.message, {
			moodleCode: error.moodleCode,
			cause: error
		});
	}
	throw error;
}
