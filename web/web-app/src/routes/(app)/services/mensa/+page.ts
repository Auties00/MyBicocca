import { prefetchPage } from '#lib/data/prefetchPage.ts';
import { allergensOptions, menuOptions } from '#lib/features/mensa/queries.ts';

export const load = prefetchPage((scope) => [menuOptions(scope), allergensOptions(scope)]);
