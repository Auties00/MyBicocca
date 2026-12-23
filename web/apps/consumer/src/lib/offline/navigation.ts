/**
 * The answer to a page load: always the network's when it gives one, whatever it says, so that the
 * first load after a deploy or a rollback runs what the host now serves (data/preloadRecovery.ts
 * reloads for that). The kept page is only for when the network fails. `preloaded`: the request the
 * browser may have made while the worker started.
 */
export async function pageFirstFromNetwork(
	preloaded: Promise<Response | undefined>,
	load: () => Promise<Response>,
	kept: () => Promise<Response | undefined>
): Promise<Response> {
	try {
		return (await preloaded) ?? (await load());
	} catch {
		return (await kept().catch(() => undefined)) ?? Response.error();
	}
}
