<script lang="ts">
	import IconShare from '~icons/ph/share-network';
	import { sharesFiles } from '#lib/features/calendars/export.svelte.ts';
	import type { CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import { compact } from '#lib/ui/media.ts';

	interface Props {
		manager: CalendarsManager;
	}

	let { manager }: Props = $props();

	const exports = $derived(manager.exports);
	const busy = $derived(exports?.preparing === true);
	/* Phones hand the file to an app; elsewhere it is saved to the downloads. */
	const shareable = $derived(compact.current && sharesFiles());

	async function run(how: 'download' | 'share') {
		if (await exports?.run(how)) manager.pageDone();
	}
</script>

{#if exports && exports.ready.length > 0}
	<Button variant="ghost" onclick={manager.pageDone}>{m.ui_close()}</Button>
{:else}
	<Button variant="ghost" disabled={busy} onclick={manager.pageDone}>
		{m.ui_cancel()}
	</Button>
	{#if shareable}
		<Button
			variant="ghost"
			icon={IconShare}
			disabled={!exports?.canExport || busy}
			onclick={() => void run('share')}
		>
			{m.calendars_export_share()}
		</Button>
	{/if}
	<Button
		variant="solid"
		loading={busy}
		disabled={!exports?.canExport}
		onclick={() => void run('download')}
	>
		{exports?.partial ? m.calendars_export_anyway() : m.calendars_export()}
	</Button>
{/if}
