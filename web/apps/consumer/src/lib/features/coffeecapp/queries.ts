import { accountKey } from '#lib/data/keys.ts';
import { policies, type QueryOptions } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { coffeecAppAccount, type CoffeecAppAccount } from './session.ts';

export function accountOptions(scope: SessionScope): QueryOptions<CoffeecAppAccount | null> {
	return {
		key: accountKey(scope.account, 'coffeecapp', 'account'),
		load: () => coffeecAppAccount(scope),
		// The balance last read stays in view, with its date, as long as the link gives no newer one.
		policy: { ...policies.live, maxAgeMs: 90 * 24 * 60 * 60_000 }
	};
}
