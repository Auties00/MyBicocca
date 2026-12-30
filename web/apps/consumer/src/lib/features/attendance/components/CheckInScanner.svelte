<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import type QrScanner from '#lib/qr/QrScanner.svelte';

	interface Props {
		open: boolean;
		onscan: (raw: string) => void;
		/** The student would rather type or paste the link. */
		onmanual: () => void;
	}

	let { open = $bindable(), onscan, onmanual }: Props = $props();

	let Scanner = $state<typeof QrScanner>();
	$effect(() => {
		if (open) void import('#lib/qr/QrScanner.svelte').then((module) => (Scanner = module.default));
	});
</script>

{#if open && Scanner}
	<Scanner
		title={m.attendance_scanner_title()}
		hint={m.attendance_qr_hint()}
		manualLabel={m.attendance_manual_code_entry()}
		onscan={(raw) => {
			open = false;
			onscan(raw);
		}}
		onclose={() => (open = false)}
		onmanual={() => {
			open = false;
			onmanual();
		}}
	/>
{/if}
