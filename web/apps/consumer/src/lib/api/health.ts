import {
	MOODLE_HEALTH_PATH,
	relayPath,
	RelayHeader,
	type MoodleHealth,
	type MoodleHealthResponse
} from '@mybicocca/relay/protocol';
import { NetworkError } from './errors.ts';
import { deadline } from './signals.ts';

/** `unknown`: the service answers, but the check itself isn't answered, which says nothing about it. */
export type Health = MoodleHealth;

/** The services a refusal is checked against. */
export type CheckedService = 'esse3' | 'moodle';

/** What a service was found to be, and how long before this check it was asked, in milliseconds. */
export interface HealthReport {
	health: Health;
	age: number;
}

/** The longest one check takes, with all there is in it. */
export const HEALTH_TIMEOUT_MS = 8_000;

/** Esse3's public list of programmes, one row of it: read from its database, and kept in no cache of its. */
const ESSE3_URL = new URL(
	'https://s3w.si.unimib.it/e3rest/api/offerta-service-v1/offerte?start=0&limit=1'
);

/**
 * Asks `service` whether it is up, with one request that carries no account and that no cache on the way
 * answers. It doesn't go through the app's transport, whose quota, second tries and place in the queue
 * are not the service's.
 *
 * It is `down` only where the relay says that the service failed, didn't answer or is in maintenance.
 * Whatever is between here and there (no connection, a slow one, a Wi-Fi's sign-in page in the place of
 * an answer, the relay refusing) says nothing about it: `unknown`, or a {@link NetworkError} where
 * nothing is reached at all.
 */
export async function askHealth(service: CheckedService): Promise<HealthReport> {
	try {
		return await (service === 'esse3' ? esse3() : moodle());
	} catch (error) {
		if (error instanceof TypeError) {
			throw new NetworkError(error.message, { cause: error, offline: navigator.onLine === false });
		}
		// It took too long, or is no JSON.
		return { health: 'unknown', age: 0 };
	}
}

async function esse3(): Promise<HealthReport> {
	const response = await fetch(relayPath(ESSE3_URL), {
		headers: { Accept: 'application/json' },
		credentials: 'omit',
		cache: 'no-store',
		signal: deadline(HEALTH_TIMEOUT_MS)
	});
	const body: unknown = await response.json().catch(() => undefined);
	return { health: read(response, body), age: 0 };
}

function read({ headers }: Response, body: unknown): Health {
	const refusal = headers.get(RelayHeader.error);
	if (refusal === 'upstream_timeout' || refusal === 'upstream_unreachable') return 'down';
	const status = headers.get(RelayHeader.status);
	// The relay's own refusal, or no answer of the relay's at all.
	if (refusal !== null || status === null) return 'unknown';
	// A page in the place of the list, with status 200: maintenance.
	if (status === '200') return Array.isArray(body) ? 'up' : 'down';
	return Number(status) >= 500 ? 'down' : 'unknown';
}

/** Moodle's public configuration, which only the relay can read: Moodle sends no CORS headers for it. */
async function moodle(): Promise<HealthReport> {
	const response = await fetch(MOODLE_HEALTH_PATH, {
		method: 'POST',
		credentials: 'omit',
		cache: 'no-store',
		signal: deadline(HEALTH_TIMEOUT_MS)
	});
	const { health, age } = (await response.json()) as Partial<MoodleHealthResponse>;
	const known = response.ok && typeof age === 'number' && (health === 'up' || health === 'down');
	return known ? { health, age } : { health: 'unknown', age: 0 };
}
