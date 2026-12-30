// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Error {
			message: string;
			/**
			 * The page's code did not load (the network failed it): not a fault of the app, and the
			 * error page offers to load it again.
			 */
			codeNotLoaded?: boolean;
			/** The address of the code that did not load, when the browser named it. */
			failedCode?: string;
			/** The browser's storage did not answer (lib/data/idb.ts) or could not be read: the error page says so. */
			storageNotAnswering?: boolean;
		}
		// interface Locals {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}

	/**
	 * Whether this is the demo build (`vite --mode demo`): it opens straight into the demo account,
	 * whose every request the fixtures in `#lib/demo` answer. Replaced by a literal at build time,
	 * so other builds drop each `__DEMO__ ? import(...) : ...` and ship none of the demo.
	 */
	const __DEMO__: boolean;

	interface ImportMetaEnv {
		/**
		 * Where the demo's recordings play from (`vite build --mode demo`), resolved against the page;
		 * unset, the open test stream on the Internet. The compatibility suite sets `/__ci/stream`.
		 */
		readonly VITE_DEMO_STREAM?: string;
	}
}

export {};
