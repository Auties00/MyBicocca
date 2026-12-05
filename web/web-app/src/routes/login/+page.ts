import { error, redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { session } from '#lib/data/session.svelte.ts';
import type { PageLoad } from './$types';

/**
 * The demo build has no sign-in: the session opens the demo account itself. `?tour` shows the
 * first-launch setup all the same, signing into the demo account again at its end.
 */
export const load: PageLoad = async ({ parent, url }) => {
	await parent();
	if (__DEMO__) {
		if (url.searchParams.has('tour')) return { tour: true };
		if (session.active !== undefined) redirect(307, resolve('calendar'));
		error(503, 'The demo could not be opened');
	}
	return { tour: false };
};
