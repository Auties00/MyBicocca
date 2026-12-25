/** A page that has not come by then is asked for beside it, past the browser's cache. */
const BESIDE_MS = 1_000;

/**
 * The answer to a page load: always the network's when it gives one, whatever it says, so that the
 * first load after a deploy or a rollback runs what the host now serves (data/preloadRecovery.ts
 * reloads for that). The kept page is only for when the network fails. `preloaded`: the request the
 * browser may have made while the worker started.
 *
 * A request made here or preloaded goes on when its page is loaded again, and Chromium's cache holds
 * the next one for the same address behind it for up to 20 s: a reload then waits for what it was
 * pressed to get past. `beside` asks past the cache, which nothing holds. It
 * counts only when it brings the page: a host may refuse a fetch where it accepts a page load. And
 * once the first has failed the kept page is given at once, even if `beside` might still answer: a
 * student offline would wait for a request that hangs.
 */
export async function pageFirstFromNetwork(
	preloaded: Promise<Response | undefined> | undefined,
	load: () => Promise<Response>,
	beside: () => Promise<Response>,
	kept: () => Promise<Response | undefined>
): Promise<Response> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const second = new Promise<Response>((answer) => {
		const ask = () =>
			beside().then(
				(response) => {
					if (response.ok) answer(response);
				},
				() => undefined
			);
		timer = setTimeout(() => void ask(), BESIDE_MS);
	});
	const first = async () => (await preloaded) ?? (await load());
	try {
		return await Promise.race([first(), second]);
	} catch {
		return (await kept().catch(() => undefined)) ?? Response.error();
	} finally {
		clearTimeout(timer);
	}
}
