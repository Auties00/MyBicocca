import type { CfExecutionContext, WorkerEnv } from './browser/cfTypes.ts';
import {
	MoodleBrowserWorker,
	MoodlePoolCoordinator,
	handleMoodleBrowserWorker
} from './browser/durableObjects.ts';
import { relay, type Env } from './handler.ts';
import { missingAsset, type Assets } from './pages.ts';
import { MOODLE_BROWSER_PREFIX, RELAY_PREFIX } from './protocol.ts';
import { SentOnce } from './sentOnce.ts';

export { MoodleBrowserWorker, MoodlePoolCoordinator, SentOnce };

/**
 * The Cloudflare Worker serving the relay and remote Moodle browser login Durable Objects; the
 * static SvelteKit app is served from the same origin as its assets, which leave to this Worker only
 * the addresses none of them has.
 */
export default {
	fetch(
		request: Request,
		env: WorkerEnv & Env & { ASSETS: Assets },
		ctx?: CfExecutionContext
	): Promise<Response> {
		const pathname = new URL(request.url).pathname;
		if (pathname.startsWith(`${MOODLE_BROWSER_PREFIX}/`)) {
			return handleMoodleBrowserWorker(request, env, ctx);
		}
		if (pathname.startsWith(RELAY_PREFIX)) return relay(request, env);
		return missingAsset(request, env.ASSETS);
	}
};
