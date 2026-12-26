<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import Button from './Button.svelte';
	import Dialog from './Dialog.svelte';
	import { shareFiles } from './files.ts';
	import { saveSheet } from './saveSheet.svelte.ts';
	import { toast } from './toast.svelte.ts';

	/** Closing the share sheet leaves this one open: the file need not be loaded again. */
	async function share() {
		if (!saveSheet.file) return;
		try {
			if (await shareFiles([saveSheet.file])) saveSheet.open = false;
		} catch {
			toast.error(m.ui_error_generic());
		}
	}
</script>

{#if saveSheet.file}
	<Dialog
		bind:open={saveSheet.open}
		title={saveSheet.file.name}
		description={m.ui_save_ready()}
		size="sm"
		onclosed={() => {
			if (!saveSheet.open) saveSheet.file = undefined;
		}}
	>
		{#snippet footer()}
			<Button variant="solid" onclick={share}>{m.ui_save_or_share()}</Button>
		{/snippet}
	</Dialog>
{/if}
