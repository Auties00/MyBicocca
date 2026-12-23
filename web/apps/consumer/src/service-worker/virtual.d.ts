declare module 'virtual:map-assets' {
	/** Where `vite.config.ts` serves the Android basemap: `/map-assets/<content hash>/`. */
	export const mapAssetsBase: string;
}

/** What `vite.config.ts` has the service worker keep; every path is relative to the base path. */
declare module 'virtual:offline' {
	/** The large scripts the app starts from, kept one by one. */
	export const scripts: string[];
	/** The app's static files. */
	export const statics: string[];
	/** The build's files that are nowhere else here: kept from their first use. */
	export const onDemand: string[];
	/**
	 * What is kept, as bundles named by their content (lib/offline/bundle.ts); `first`: what the app
	 * starts from; `inMemory`: held there while the worker runs.
	 */
	export const bundles: {
		file: string;
		/** The file with its index alone. */
		index: string;
		size: number;
		integrity: string;
		first: boolean;
		inMemory: boolean;
	}[];
}
