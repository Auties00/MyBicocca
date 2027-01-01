/* eslint-disable svelte/prefer-svelte-reactivity -- the map never changes; what it holds does */
import { untrack } from 'svelte';
import type {
	Announced,
	AppCrashes,
	Platform,
	ServiceReport,
	Usage,
	WebError
} from '@mybicocca/lab-server/protocol';
import { ApiError, app, type AppApi } from '#lib/api.ts';

const MINUTE = 60_000;
/** The server's answer when it has no key for something. */
const NOT_CONNECTED = 501;

/** Something the server finds out elsewhere, kept while other pages are open. */
export class Source<T> {
	found = $state.raw<T>();
	/** Why there is nothing new, in words that end a sentence. */
	problem = $state<string>();
	/** The server has no key for it yet. */
	unconnected = $state(false);
	looking = $state(false);
	atMs = $state(0);
	readonly #find: () => Promise<T>;
	readonly #everyMs: number;

	constructor(find: () => Promise<T>, everyMs: number) {
		this.#find = find;
		this.#everyMs = everyMs;
	}

	async look(asked = false): Promise<void> {
		if (this.looking || (!asked && Date.now() - this.atMs < this.#everyMs)) return;
		this.looking = true;
		try {
			this.found = await this.#find();
			this.problem = undefined;
			this.unconnected = false;
		} catch (e) {
			if (!(e instanceof ApiError)) throw e;
			this.problem = e.message;
			this.unconnected = e.status === NOT_CONNECTED;
		} finally {
			this.atMs = Date.now();
			this.looking = false;
		}
	}
}

export interface Insights {
	services: Source<ServiceReport[]>;
	crashes: Source<AppCrashes[]>;
	webErrors: Source<WebError[]>;
	usage: (platform: Platform | null) => Source<Usage>;
	announced: Source<Announced>;
}

export function insightsFrom(api: AppApi): Insights {
	const usage = new Map(
		([null, 'android', 'ios', 'web'] as const).map((p) => [
			p,
			new Source(() => api.usage(p), 15 * MINUTE)
		])
	);
	return {
		services: new Source(api.services, 5 * MINUTE),
		crashes: new Source(api.crashes, 10 * MINUTE),
		webErrors: new Source(api.webErrors, 10 * MINUTE),
		usage: (platform) => usage.get(platform)!,
		announced: new Source(api.announced, MINUTE)
	};
}

let shared: Insights | undefined;

/** The same for every page. */
export const openInsights = (): Insights => (shared ??= insightsFrom(app));

/** Looks again now and then while the page is seen, until the returned function is called. */
export function watching(...sources: Source<unknown>[]): () => void {
	const look = () => {
		if (!document.hidden) untrack(() => sources.forEach((source) => void source.look()));
	};
	look();
	const timer = setInterval(look, MINUTE);
	document.addEventListener('visibilitychange', look);
	return () => {
		clearInterval(timer);
		document.removeEventListener('visibilitychange', look);
	};
}
