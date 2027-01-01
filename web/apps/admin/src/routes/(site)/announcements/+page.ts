import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';

/** Where the announcements were before they belonged to App. */
export const load = () => redirect(308, resolve('/(site)/app/announcements'));
