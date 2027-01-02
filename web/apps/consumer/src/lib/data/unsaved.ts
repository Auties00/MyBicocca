import { m } from '#lib/paraglide/messages.js';
import { toast } from '#lib/ui/toast.svelte.ts';

let told = false;

/**
 * Tells the student that something they chose is not known to be saved: the storage refused it, or gave
 * no answer (idb.ts), and the page shows it all the same. Once, where several fail together.
 */
export function tellUnsaved(): void {
	if (told) return;
	told = true;
	setTimeout(() => (told = false), 10_000);
	toast.show({ message: m.common_save_failed(), tone: 'warning', afterLock: 'same-account' });
}
