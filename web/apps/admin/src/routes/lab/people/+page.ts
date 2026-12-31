import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';

/** Where the people were before the rest of the site had them. */
export const load = () => redirect(308, resolve('/(site)/people'));
