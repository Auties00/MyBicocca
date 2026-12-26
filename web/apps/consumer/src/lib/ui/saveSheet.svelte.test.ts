import { flushSync } from 'svelte';
import { expect, it } from 'vitest';
import { saveSheet } from './saveSheet.svelte.ts';

it('a file that waits is not offered to the next account, nor on the sign-in page', () => {
	let account = $state<string | null>('a');
	const stop = $effect.root(() => saveSheet.belongsTo(() => account));
	flushSync();
	for (const next of ['b', null]) {
		saveSheet.offer(new File(['%PDF'], 'Ricevuta.pdf'));
		flushSync();
		expect([saveSheet.open, saveSheet.file?.name]).toEqual([true, 'Ricevuta.pdf']);
		account = next;
		flushSync();
		expect([saveSheet.open, saveSheet.file]).toEqual([false, undefined]);
	}
	stop();
});
