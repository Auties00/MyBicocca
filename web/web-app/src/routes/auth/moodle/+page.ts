import { session } from '#lib/data/session.svelte.ts';

/** The page the browser opens for e-learning's link: it needs the accounts, not a signed-in app. */
export async function load(): Promise<void> {
	await session.load();
}
