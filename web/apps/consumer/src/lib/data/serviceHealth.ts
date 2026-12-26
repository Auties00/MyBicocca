/**
 * Whether a service that refused what is kept for it (a password, a key) is up: only then does a
 * refusal say something about what was refused. Asked after a refusal and never otherwise, once for
 * every caller and tab at the same time.
 */
import { HEALTH_TIMEOUT_MS, type CheckedService, type Health } from '#lib/api/health.ts';
import type { Transport } from '#lib/api/transport.ts';
import { idbGet, idbPut } from './idb.ts';
import { singleFlight } from './locks.ts';

/** How long one answer holds for other refusals of the same moment. */
export const UP_MS = 60_000;
/** How long a service found down isn't asked again. */
export const DOWN_MS = 5 * 60_000;
/** Another tab's check is waited for as long as one takes. */
const WAIT = { waitMs: HEALTH_TIMEOUT_MS, without: true };

interface Verdict {
	health: Health;
	/** When it was asked, in epoch milliseconds. */
	at: number;
}

/**
 * The health of `service`, asked after `refusedAt`: a service found up before it refused proves nothing,
 * so an `up` from before it is `unknown`, however fresh. One found down in the last five minutes is
 * still taken for down. With another tab's check to wait for, it takes twice a check's time at most.
 */
export async function serviceHealth(
	service: CheckedService,
	transport: Pick<Transport, 'health'>,
	refusedAt: number,
	now: () => number = Date.now
): Promise<Health> {
	const key = `health/${service}`;
	/** Said of a time after the refusal, or down as of late. */
	const counts = ({ health, at }: Verdict) =>
		health === 'down' ? now() - at < DOWN_MS : at >= refusedAt;
	const holds = (verdict: Verdict) => {
		const age = now() - verdict.at;
		// Not one from before the clock was set back.
		return age >= 0 && counts(verdict) && (verdict.health === 'down' || age < UP_MS);
	};
	const ask = () =>
		singleFlight(
			`health:${service}`,
			async (): Promise<Verdict> => {
				const kept = await idbGet<Verdict>('meta', key).catch(() => undefined);
				if (kept !== undefined && holds(kept)) return kept;
				const asked = now();
				const { health, age } = await transport.health(service);
				const verdict = { health, at: asked - age };
				// Not kept: the next refusal asks again.
				await idbPut('meta', key, verdict).catch(() => undefined);
				return verdict;
			},
			WAIT
		);
	let verdict = await ask();
	// One under way already as this refusal came may have been asked before it.
	if (!counts(verdict)) verdict = await ask();
	return counts(verdict) ? verdict.health : 'unknown';
}
