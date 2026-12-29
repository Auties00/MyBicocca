import { expect, it } from 'vitest';
import { lastOpen } from './lastOpen.svelte.ts';

it('follows the value while open, and keeps the last one once closed', () => {
	let event = $state<string | undefined>();
	const shown = lastOpen(
		() => event !== undefined,
		() => event
	);
	expect(shown.current).toBeUndefined();
	event = 'Analisi 1';
	expect(shown.current).toBe('Analisi 1');
	event = 'Fisica';
	expect(shown.current).toBe('Fisica');
	event = undefined;
	expect(shown.current).toBe('Fisica');
	event = 'Algebra';
	expect(shown.current).toBe('Algebra');
});
