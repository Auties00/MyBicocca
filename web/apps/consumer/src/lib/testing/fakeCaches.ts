const pathOf = (request: RequestInfo | URL) =>
	new URL(request instanceof Request ? request.url : String(request), 'https://app.test').pathname;

/**
 * A `CacheStorage` in memory, short of what the app doesn't use: requests match by path alone. A
 * body is read whole before its entry appears, as browsers do.
 */
export class FakeCaches {
	readonly stores = new Map<string, Map<string, { body: Blob; type: string }>>();
	/** How many entries were ever written. */
	writes = 0;
	/** Set, every write fails with it. */
	full?: Error;

	#cache(name: string) {
		let store = this.stores.get(name);
		if (!store) this.stores.set(name, (store = new Map()));
		const entries = store;
		return {
			keys: async () => [...entries.keys()].map((path) => new Request(`https://app.test${path}`)),
			match: async (request: RequestInfo | URL) => {
				const kept = entries.get(pathOf(request));
				return kept && new Response(kept.body, { headers: { 'Content-Type': kept.type } });
			},
			put: async (request: RequestInfo | URL, response: Response) => {
				const body = await response.blob();
				if (this.full) throw this.full;
				this.writes++;
				entries.set(pathOf(request), {
					body,
					type: response.headers.get('Content-Type') ?? ''
				});
			},
			delete: async (request: RequestInfo | URL) => entries.delete(pathOf(request))
		};
	}

	async open(name: string) {
		return this.#cache(name);
	}
	async has(name: string) {
		return this.stores.has(name);
	}
	async keys() {
		return [...this.stores.keys()];
	}
	async delete(name: string) {
		return this.stores.delete(name);
	}
	async match(request: RequestInfo | URL, options?: MultiCacheQueryOptions) {
		const names = options?.cacheName ? [options.cacheName] : [...this.stores.keys()];
		for (const name of names) {
			const kept = this.stores.has(name) && (await this.#cache(name).match(request));
			if (kept) return kept;
		}
		return undefined;
	}

	/** The paths kept in a cache, sorted. */
	paths(name: string): string[] {
		return [...(this.stores.get(name)?.keys() ?? [])].sort();
	}
	/** Puts text in directly. */
	seed(name: string, files: Record<string, string>): void {
		this.#cache(name);
		for (const [path, body] of Object.entries(files))
			this.stores.get(name)?.set(path, { body: new Blob([body]), type: 'text/plain' });
	}
	asCacheStorage(): CacheStorage {
		return this as unknown as CacheStorage;
	}
}
