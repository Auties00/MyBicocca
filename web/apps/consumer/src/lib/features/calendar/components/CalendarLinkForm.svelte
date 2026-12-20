<script lang="ts">
	import type { Snippet } from 'svelte';
	import IconLink from '~icons/ph/link';
	import IconScan from '~icons/ph/scan';
	import { onMount } from 'svelte';
	import { linkFragment } from '#lib/features/calendars/link.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { canScanQr } from '#lib/qr/camera.ts';
	import QrScanner from '#lib/qr/QrScanner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import TextField from '#lib/ui/TextField.svelte';

	interface Props {
		/** The form's id, for a submit button outside it. */
		id: string;
		/** Opens the shared calendar of a link pasted or scanned: its fragment. */
		onopen: (fragment: string) => void;
		/** What follows the field and the scan button inside the form, such as its own submit. */
		children?: Snippet;
	}

	let { id, onopen, children }: Props = $props();

	let pasted = $state('');
	let tried = $state(false);
	let canScan = $state(false);
	let scanning = $state(false);
	const fragment = $derived(linkFragment(pasted));

	onMount(() => {
		void canScanQr().then((available) => (canScan = available));
	});

	/* A code that isn't a calendar link stays in the field, with the error under it. */
	function open() {
		tried = true;
		if (fragment === null) return;
		onopen(fragment);
		pasted = '';
		tried = false;
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		open();
	}

	function scanned(raw: string) {
		scanning = false;
		pasted = raw.trim();
		open();
	}
</script>

<form {id} class="form" onsubmit={submit}>
	<TextField
		label={m.calendars_import_link()}
		icon={IconLink}
		bind:value={pasted}
		placeholder="https://web.mybicocca.it/calendario#…"
		error={tried && fragment === null ? m.calendars_import_link_invalid() : undefined}
		autocomplete="off"
		spellcheck={false}
	/>
	{#if canScan || children}
		<div class="actions">
			{#if canScan}
				<Button variant="ghost" icon={IconScan} onclick={() => (scanning = true)}>
					{m.calendars_import_scan()}
				</Button>
			{/if}
			{@render children?.()}
		</div>
	{/if}
</form>

{#if scanning}
	<QrScanner
		title={m.calendars_import_scanner_title()}
		hint={m.calendars_import_scanner_hint()}
		manualLabel={m.calendars_import_paste()}
		onscan={scanned}
		onclose={() => (scanning = false)}
	/>
{/if}

<style>
	.form {
		display: grid;
		gap: var(--sp-4);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2);
		justify-content: space-between;
	}
</style>
