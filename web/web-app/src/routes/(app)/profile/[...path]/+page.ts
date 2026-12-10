import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { PROFILE_PARAM } from '#lib/features/profile/pane.svelte.ts';
import type { PageLoad } from './$types';

/**
 * The Profile is a pane, never a page: an address of it loaded directly opens the calendar, which
 * opens the pane on that address. In the app, links to it open the pane over the page in place.
 */
export const load: PageLoad = ({ url }) => {
	const params = new URLSearchParams({ [PROFILE_PARAM]: `${url.pathname}${url.search}` });
	redirect(307, `${resolve('calendar')}?${params}`);
};
