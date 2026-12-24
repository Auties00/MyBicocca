import type { Environment } from 'vitest/runtime';

/**
 * Vitest environment for tests of runes (`*.svelte.test.ts`): Node as it is, with the modules built
 * as for a browser, so effects run and state is reactive.
 */
export default {
	name: 'client',
	viteEnvironment: 'client',
	setup: () => ({ teardown: () => undefined })
} satisfies Environment;
