import { resolve } from '$app/paths';
import type { ResolvedPathname } from '$app/types';

/** What has a page of its own where the page has one column (`?view=tag`). */
export const COFFEECAPP_PARTS = ['tag', 'cards', 'account'] as const;
export type CoffeecAppPart = (typeof COFFEECAPP_PARTS)[number];

export function coffeecAppPart(value: string | null): CoffeecAppPart | undefined {
	return COFFEECAPP_PARTS.find((part) => part === value);
}

export function coffeecAppHref(part?: CoffeecAppPart): ResolvedPathname {
	const path = resolve('services/coffeecapp');
	return part ? (`${path}?view=${part}` as ResolvedPathname) : path;
}
