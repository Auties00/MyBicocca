/** People's pictures, loaded to be drawn on a canvas. */
class Pictures {
	#ready = $state.raw<ReadonlyMap<string, HTMLImageElement>>(new Map());
	readonly #asked = new Set<string>();

	/** Undefined while it loads, or if it can't. */
	get(url: string): HTMLImageElement | undefined {
		const picture = this.#ready.get(url);
		if (!picture) queueMicrotask(() => this.#load(url));
		return picture;
	}

	#load(url: string): void {
		if (this.#asked.has(url)) return;
		this.#asked.add(url);
		const image = new Image();
		image.onload = () => (this.#ready = new Map([...this.#ready, [url, image]]));
		image.src = url;
	}
}

export const pictures = new Pictures();
