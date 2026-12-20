import { accountKey } from '#lib/data/keys.ts';
import type { QueryOptions } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { coffeecAppAccount, type CoffeecAppAccount } from './session.ts';

export function accountOptions(scope: SessionScope): QueryOptions<CoffeecAppAccount | null> {
	return {
		key: accountKey(scope.account, 'coffeecapp', 'account'),
		load: () => coffeecAppAccount(scope)
	};
}
