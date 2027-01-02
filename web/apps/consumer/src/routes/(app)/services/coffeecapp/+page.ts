import { prefetchPage } from '#lib/data/prefetchPage.ts';
import { accountOptions } from '#lib/features/coffeecapp/queries.ts';

export const load = prefetchPage((scope) => [accountOptions(scope)]);
