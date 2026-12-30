import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import { session } from '#lib/data/session.svelte.ts';
import { storageNotAnswering } from '#lib/data/storageNotAnswering.ts';

/** Signed-out visitors go to the login page. */
export async function load(): Promise<void> {
	await session.load();
	if (session.storageNotAnswering) storageNotAnswering();
	if (session.active === undefined) redirect(307, resolve('login'));
}
