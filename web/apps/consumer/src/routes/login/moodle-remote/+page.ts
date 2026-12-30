import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import type { PageLoad } from './$types';

/** The demo signs itself in: this page would open the university's own sign-in. */
export const load: PageLoad = () => {
	if (__DEMO__) redirect(307, resolve('login'));
};
