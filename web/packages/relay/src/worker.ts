import type { CfExecutionContext, WorkerEnv } from './browser/cfTypes.ts';
import {
	MoodleBrowserWorker,
	MoodlePoolCoordinator,
	handleMoodleBrowserWorker
} from './browser/durableObjects.ts';
import { relay, type Env } from './handler.ts';
import { MOODLE_BROWSER_PREFIX } from './protocol.ts';

export { MoodleBrowserWorker, MoodlePoolCoordinator };

/**
 * The Cloudflare Worker serving the relay and remote Moodle browser login Durable Objects; the
 * static SvelteKit app is served from the same origin as its assets.
 */
export default {
	fetch(request: Request, env: WorkerEnv & Env, ctx?: CfExecutionContext): Promise<Response> {
		const pathname = new URL(request.url).pathname;
		if (pathname.startsWith(`${MOODLE_BROWSER_PREFIX}/`)) {
			return handleMoodleBrowserWorker(request, env, ctx);
		}
		return relay(request, env);
	}
};
